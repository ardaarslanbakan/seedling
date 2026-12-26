import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDayStats, db, type Course, type Item, type Progress } from '../db';
import { Session, shuffle, type Mode, type Question } from '../session';
import { blankProgress, isDue, plant, practice, review } from '../srs';
import { checkAnswer, isCorrect, specialChars, type Verdict } from '../answer';
import { canPlay, playItem, resolveMedia, stopAudio } from '../audio';
import { go } from '../hooks';
import { Close, Heart, Speaker } from './icons';

interface Loaded {
  course: Course;
  session: Session;
  progress: Map<string, Progress>;
  chars: string[];
}

const SPEED_MS = 9000;

const TITLES: Record<Mode, string> = { learn: 'Learning', review: 'Review', difficult: 'Difficult words', speed: 'Speed review' };

async function build(mode: Mode, courseId: string, levelId?: string): Promise<Loaded | null> {
  const course = await db.courses.get(courseId);
  if (!course) return null;
  const [levels, allItems, progressArr] = await Promise.all([
    db.levels.where('courseId').equals(courseId).sortBy('order'),
    db.items.where('courseId').equals(courseId).toArray(),
    db.progress.where('courseId').equals(courseId).toArray(),
  ]);
  const progress = new Map(progressArr.map((p) => [p.itemId, p]));
  const levelOrder = new Map(levels.map((l, i) => [l.id, i]));
  const items = allItems
    .filter((i) => !progress.get(i.id)?.ignored)
    .sort((a, b) => (levelOrder.get(a.levelId) ?? 0) - (levelOrder.get(b.levelId) ?? 0) || a.order - b.order);
  const scoped = levelId ? items.filter((i) => i.levelId === levelId) : items;
  const now = Date.now();

  let chosen: Item[];
  switch (mode) {
    case 'learn':
      chosen = scoped.filter((i) => !progress.get(i.id)?.planted).slice(0, course.newPerSession);
      break;
    case 'review': {
      const planted = scoped.filter((i) => progress.get(i.id)?.planted);
      const due = planted.filter((i) => isDue(progress.get(i.id), now)).sort((a, b) => progress.get(a.id)!.due - progress.get(b.id)!.due);
      // Reviewing a single level with nothing due: practise the whole level.
      chosen = (due.length || !levelId ? due : shuffle(planted)).slice(0, course.reviewPerSession);
      break;
    }
    case 'difficult':
      chosen = shuffle(scoped.filter((i) => progress.get(i.id)?.difficult)).slice(0, 20);
      break;
    case 'speed':
      chosen = shuffle(scoped.filter((i) => progress.get(i.id)?.planted)).slice(0, 100);
      break;
  }
  const session = new Session(mode, course, chosen, items, { canPlay: (it) => canPlay(course, it) });
  const typed = course.typingMode === 'definition' ? items.map((i) => i.definition) : course.typingMode === 'both' ? items.flatMap((i) => [i.word, i.definition]) : items.map((i) => i.word);
  return { course, session, progress, chars: specialChars(typed) };
}

type Feedback = { correct: boolean; verdict?: Verdict; given?: string; points: number } | null;

export default function SessionView({ mode, courseId, levelId }: { mode: Mode; courseId: string; levelId?: string }) {
  const [round, setRound] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null | undefined>(undefined);
  const [q, setQ] = useState<Question | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [done, setDone] = useState(false);
  const [, force] = useState(0);
  const answered = useRef(new Set<string>());
  const exitTo = levelId ? `c/${courseId}/l/${levelId}` : `c/${courseId}`;

  useEffect(() => {
    let live = true;
    setLoaded(undefined);
    setDone(false);
    setFeedback(null);
    answered.current = new Set();
    build(mode, courseId, levelId).then((l) => {
      if (!live) return;
      setLoaded(l);
      if (l) {
        const first = l.session.next();
        setQ(first);
        if (!first) setDone(true);
      }
    });
    return () => {
      live = false;
      stopAudio();
    };
  }, [mode, courseId, levelId, round]);

  const advance = useCallback(() => {
    if (!loaded) return;
    stopAudio();
    setFeedback(null);
    const n = loaded.session.next();
    setQ(n);
    if (!n) setDone(true);
  }, [loaded]);

  const persist = useCallback(
    async (question: Question, correct: boolean, points: number) => {
      if (!loaded) return;
      const { session, progress } = loaded;
      const item = question.item;
      const p = progress.get(item.id) ?? blankProgress(item);
      const res = session.results.get(item.id)!;
      let next: Progress | null = null;
      let learned = 0;
      let reviewed = 0;
      if (session.mode === 'learn') {
        if (res.done && !p.planted) {
          next = plant(p, Date.now(), res.mistakes);
          learned = 1;
        }
      } else if (!answered.current.has(item.id)) {
        answered.current.add(item.id);
        next = session.mode === 'review' ? review(p, correct) : practice(p, correct);
        reviewed = session.mode === 'review' ? 1 : 0;
      }
      if (next) {
        progress.set(item.id, next);
        await db.progress.put(next);
      }
      if (points || learned || reviewed) await addDayStats({ points, learned, reviewed });
    },
    [loaded],
  );

  const submit = useCallback(
    (correct: boolean, verdict?: Verdict, given?: string) => {
      if (!loaded || !q || feedback) return;
      const points = loaded.session.answer(q, correct);
      persist(q, correct, points);
      if (q.kind === 'present') {
        advance();
        return;
      }
      setFeedback({ correct, verdict, given, points });
      force((x) => x + 1);
      if (correct && canPlay(loaded.course, q.item)) playItem(loaded.course, q.item);
    },
    [loaded, q, feedback, persist, advance],
  );

  // Auto-advance after a correct answer (and after any answer in speed review).
  useEffect(() => {
    if (!feedback) return;
    const speed = loaded?.session.mode === 'speed';
    if (!feedback.correct && !speed) return;
    const slow = feedback.verdict === 'typo' || feedback.verdict === 'accent';
    const t = setTimeout(advance, !feedback.correct ? 1600 : slow ? 1800 : speed ? 450 : 900);
    return () => clearTimeout(t);
  }, [feedback, advance, loaded]);

  // Enter continues after a wrong answer.
  useEffect(() => {
    if (!feedback) return;
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        advance();
      }
    };
    const t = setTimeout(() => window.addEventListener('keydown', on), 150);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', on);
    };
  }, [feedback, advance]);

  if (loaded === undefined) return <div className="session" />;
  if (loaded === null)
    return (
      <div className="shell empty">
        <h2>Course not found</h2>
        <a className="btn" href="#/">
          Home
        </a>
      </div>
    );

  const { session, course } = loaded;

  if (done || !q) {
    return <Summary session={session} course={course} onAgain={() => setRound((r) => r + 1)} exitTo={exitTo} />;
  }

  return (
    <div className="session">
      <div className="session-top">
        <button className="btn ghost small" onClick={() => go(exitTo)} aria-label="Quit session">
          <Close />
        </button>
        <div className="bar" aria-label="Session progress">
          <span style={{ width: `${session.progress * 100}%` }} />
        </div>
        {session.mode === 'speed' && (
          <div className="lives" aria-label={`${session.lives} lives`}>
            {[0, 1, 2].map((i) => (
              <Heart key={i} filled={i < session.lives} />
            ))}
          </div>
        )}
        <div className="score">{session.score}</div>
      </div>
      <div className="session-body">
        {session.mode === 'speed' && !feedback && <SpeedTimer key={`timer-${q.seq}`}onTimeout={() => submit(false)} />}
        <QuestionView key={q.seq} q={q} course={course} chars={loaded.chars} feedback={feedback} onSubmit={submit} />
        {feedback && <FeedbackPanel q={q} course={course} feedback={feedback} onContinue={advance} />}
      </div>
    </div>
  );
}

function SpeedTimer({ onTimeout }: { onTimeout: () => void }) {
  const [left, setLeft] = useState(1);
  const cb = useRef(onTimeout);
  cb.current = onTimeout;
  useEffect(() => {
    const start = performance.now();
    let raf = 0;
    const tick = () => {
      const f = 1 - (performance.now() - start) / SPEED_MS;
      setLeft(Math.max(0, f));
      if (f <= 0) cb.current();
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <div className="timer" style={{ width: `${left * 100}%`, background: left < 0.3 ? 'var(--bad)' : undefined }} />;
}

function MediaImg({ course, item }: { course: Course; item: Item }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    resolveMedia(course, item.image).then(setUrl);
  }, [course, item.image]);
  return url ? <img className="prompt-img" src={url} alt="" /> : null;
}

const KIND_LABEL: Record<Question['kind'], string> = {
  present: 'New word',
  mc: 'Pick the meaning',
  mcReverse: 'Pick the word',
  typing: 'Type the word',
  typingReverse: 'Type the meaning',
  tapping: 'Build the answer',
  audio: 'What do you hear?',
};

function QuestionView({
  q,
  course,
  chars,
  feedback,
  onSubmit,
}: {
  q: Question;
  course: Course;
  chars: string[];
  feedback: Feedback;
  onSubmit: (correct: boolean, verdict?: Verdict, given?: string) => void;
}) {
  const sideLabel = q.promptSide === 'word' ? course.wordLabel : course.defLabel;
  const promptIsWord = q.promptSide === 'word';

  useEffect(() => {
    if ((q.kind === 'present' || q.kind === 'audio' || (promptIsWord && q.kind !== 'mc')) && canPlay(course, q.item)) playItem(course, q.item);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.seq]);

  if (q.kind === 'present') return <Present q={q} course={course} onContinue={() => onSubmit(true)} />;

  return (
    <>
      <div className="card prompt-card">
        <div className="prompt-kind">{KIND_LABEL[q.kind]}</div>
        {q.kind === 'audio' ? (
          <button className="btn big" onClick={() => playItem(course, q.item)} aria-label="Play again" style={{ padding: 24, borderRadius: 999 }}>
            <Speaker width={40} height={40} />
          </button>
        ) : (
          <>
            <div className="faint">{sideLabel}</div>
            <div className="prompt-text">{q.prompt}</div>
            {!promptIsWord && q.item.image && <MediaImg course={course} item={q.item} />}
            {promptIsWord && canPlay(course, q.item) && (
              <button className="btn ghost small" onClick={() => playItem(course, q.item)} aria-label="Play">
                <Speaker />
              </button>
            )}
          </>
        )}
      </div>
      {(q.kind === 'mc' || q.kind === 'mcReverse' || q.kind === 'audio') && <Choices q={q} feedback={feedback} onSubmit={onSubmit} />}
      {(q.kind === 'typing' || q.kind === 'typingReverse') && <Typing q={q} course={course} chars={chars} feedback={feedback} onSubmit={onSubmit} />}
      {q.kind === 'tapping' && <Tapping q={q} feedback={feedback} onSubmit={onSubmit} />}
    </>
  );
}

function Present({ q, course, onContinue }: { q: Question; course: Course; onContinue: () => void }) {
  const [mem, setMem] = useState(q.item.mem ?? '');
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        onContinue();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [onContinue]);

  const saveMem = async () => {
    const v = mem.trim();
    q.item.mem = v || undefined;
    await db.items.update(q.item.id, { mem: v || undefined });
    setEditing(false);
  };

  return (
    <>
      <div className="card prompt-card">
        <div className="prompt-kind">{KIND_LABEL.present}</div>
        <div className="faint">{course.wordLabel}</div>
        <div className="prompt-text">{q.item.word}</div>
        {canPlay(course, q.item) && (
          <button className="btn ghost small" onClick={() => playItem(course, q.item)} aria-label="Play">
            <Speaker /> Listen
          </button>
        )}
        <div className="faint" style={{ marginTop: 12 }}>
          {course.defLabel}
        </div>
        <div className="present-def">{q.item.definition}</div>
        {q.item.extra && <div className="extra">{q.item.extra}</div>}
        {q.item.image && <MediaImg course={course} item={q.item} />}
        {editing ? (
          <div className="stack" style={{ width: '100%', marginTop: 8 }}>
            <textarea className="input" autoFocus value={mem} onChange={(e) => setMem(e.target.value)} placeholder="A silly picture or story that links the word to its meaning" style={{ minHeight: 70 }} />
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn small primary" onClick={saveMem}>
                Save mem
              </button>
              <button className="btn small ghost" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : q.item.mem ? (
          <div className="mem" style={{ marginTop: 8 }} onClick={() => setEditing(true)} title="Click to edit">
            {q.item.mem}
          </div>
        ) : (
          <button className="btn ghost small" onClick={() => setEditing(true)}>
            + Add a mem
          </button>
        )}
      </div>
      <div className="session-foot">
        <button className="btn primary big block" onClick={onContinue} autoFocus>
          Got it — next
        </button>
      </div>
    </>
  );
}

function Choices({ q, feedback, onSubmit }: { q: Question; feedback: Feedback; onSubmit: (correct: boolean, v?: Verdict, given?: string) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const options = q.options ?? [];
  const choose = useCallback(
    (o: string) => {
      if (feedback) return;
      setPicked(o);
      onSubmit(o === q.answer, o === q.answer ? 'correct' : 'wrong', o);
    },
    [feedback, onSubmit, q.answer],
  );
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (n >= 1 && n <= options.length) choose(options[n - 1]);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [options, choose]);

  return (
    <div className="options">
      {options.map((o, i) => {
        const cls = feedback ? (o === q.answer ? 'right' : o === picked ? 'wrong' : '') : '';
        return (
          <button key={i} className={`btn option ${cls}`} onClick={() => choose(o)} disabled={!!feedback && !cls}>
            <kbd>{i + 1}</kbd>
            <span>{o}</span>
          </button>
        );
      })}
    </div>
  );
}

function Typing({ q, course, chars, feedback, onSubmit }: { q: Question; course: Course; chars: string[]; feedback: Feedback; onSubmit: (correct: boolean, v?: Verdict, given?: string) => void }) {
  const [value, setValue] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const check = () => {
    if (feedback) return;
    if (!value.trim()) return;
    const v = checkAnswer(value, q.answer, q.alts, course.strictAccents);
    onSubmit(isCorrect(v), v, value);
  };
  const insert = (ch: string) => {
    const el = ref.current;
    if (!el) return setValue((v) => v + ch);
    const s = el.selectionStart ?? value.length;
    const e = el.selectionEnd ?? value.length;
    const nv = value.slice(0, s) + ch + value.slice(e);
    setValue(nv);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + ch.length, s + ch.length);
    });
  };
  const showChars = q.kind === 'typing' || course.typingMode !== 'word';
  return (
    <div className="stack">
      <input
        ref={ref}
        className={`input type-input ${feedback ? (feedback.correct ? 'right' : 'wrong') : ''}`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !feedback) {
            e.preventDefault();
            e.stopPropagation();
            check();
          }
        }}
        readOnly={!!feedback}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        lang={q.kind === 'typing' ? course.wordLang || undefined : undefined}
        aria-label="Your answer"
        placeholder="Type your answer"
      />
      {showChars && chars.length > 0 && !feedback && (
        <div className="chars">
          {chars.map((c) => (
            <button key={c} className="btn small" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
      {!feedback && (
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn ghost" onClick={() => onSubmit(false, 'wrong', '')}>
            I don't know
          </button>
          <button className="btn primary big" onClick={check} disabled={!value.trim()}>
            Check
          </button>
        </div>
      )}
    </div>
  );
}

function Tapping({ q, feedback, onSubmit }: { q: Question; feedback: Feedback; onSubmit: (correct: boolean, v?: Verdict, given?: string) => void }) {
  const tiles = useMemo(() => (q.tiles ?? []).map((t, i) => ({ t, i })), [q.tiles]);
  const [chosen, setChosen] = useState<number[]>([]);
  const check = () => {
    const given = chosen.map((i) => tiles[i].t).join(' ');
    const v = checkAnswer(given, q.answer, q.alts, true);
    onSubmit(v === 'correct', v === 'correct' ? 'correct' : 'wrong', given);
  };
  return (
    <div className="stack">
      <div className="tiles tile-answer">
        {chosen.map((i) => (
          <button key={i} className="btn" disabled={!!feedback} onClick={() => setChosen((c) => c.filter((x) => x !== i))}>
            {tiles[i].t}
          </button>
        ))}
      </div>
      <div className="tiles">
        {tiles.map(({ t, i }) => (
          <button key={i} className="btn" disabled={!!feedback || chosen.includes(i)} style={{ visibility: chosen.includes(i) ? 'hidden' : 'visible' }} onClick={() => setChosen((c) => [...c, i])}>
            {t}
          </button>
        ))}
      </div>
      {!feedback && (
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn ghost" onClick={() => onSubmit(false, 'wrong', '')}>
            I don't know
          </button>
          <button className="btn primary big" onClick={check} disabled={!chosen.length}>
            Check
          </button>
        </div>
      )}
    </div>
  );
}

function FeedbackPanel({ q, course, feedback, onContinue }: { q: Question; course: Course; feedback: NonNullable<Feedback>; onContinue: () => void }) {
  const head = feedback.correct
    ? feedback.verdict === 'typo'
      ? 'Close enough — watch the spelling'
      : feedback.verdict === 'accent'
        ? 'Right — mind the accents'
        : `Correct! +${feedback.points}`
    : 'Not quite';
  const showAnswer = !feedback.correct || feedback.verdict === 'typo' || feedback.verdict === 'accent';
  return (
    <div className={`feedback ${feedback.correct ? 'right' : 'wrong'}`} role="status">
      <div className="head">{head}</div>
      {showAnswer && (
        <>
          {!feedback.correct && feedback.given && <div className="faint">You answered: {feedback.given}</div>}
          <div className="faint">The answer is</div>
          <div className="answer">{q.answer}</div>
          {!feedback.correct && (
            <div className="muted">
              {q.item.word} = {q.item.definition}
              {q.item.extra && <span className="faint"> · {q.item.extra}</span>}
            </div>
          )}
          {!feedback.correct && q.item.mem && <div className="mem">{q.item.mem}</div>}
        </>
      )}
      {!feedback.correct && (
        <div className="row" style={{ marginTop: 8 }}>
          {canPlay(course, q.item) && (
            <button className="btn small" onClick={() => playItem(course, q.item)}>
              <Speaker /> Listen
            </button>
          )}
          <div className="spacer" />
          <button className="btn primary" onClick={onContinue} autoFocus>
            Continue
          </button>
        </div>
      )}
    </div>
  );
}

function Summary({ session, course, onAgain, exitTo }: { session: Session; course: Course; onAgain: () => void; exitTo: string }) {
  const results = [...session.results.values()];
  const empty = results.length === 0;
  const right = results.filter((r) => r.firstTry && r.done).length;
  return (
    <div className="shell" style={{ paddingTop: 32 }}>
      <div className="card stack" style={{ maxWidth: 620, margin: '0 auto' }}>
        {empty ? (
          <>
            <h1>Nothing to do here</h1>
            <p className="muted">
              {session.mode === 'learn'
                ? 'Every word in this selection is already learned.'
                : session.mode === 'review'
                  ? 'No words need reviewing right now. Come back later.'
                  : session.mode === 'difficult'
                    ? 'No difficult words. Nice.'
                    : 'Learn some words first.'}
            </p>
          </>
        ) : (
          <>
            <div className="faint">{TITLES[session.mode]} complete</div>
            <h1>
              {session.mode === 'learn'
                ? `${results.length} new word${results.length === 1 ? '' : 's'} planted`
                : session.mode === 'speed'
                  ? `${session.score} points`
                  : `${right} of ${results.length} right first time`}
            </h1>
            <div className="row">
              <span className="badge sun">+{session.score} points</span>
            </div>
            <div className="summary-list">
              {results
                .filter((r) => r.done || session.mode !== 'speed')
                .map((r) => (
                  <div key={r.item.id}>
                    <span style={{ fontWeight: 800 }}>{r.item.word}</span>
                    <span className="muted" style={{ textAlign: 'right' }}>
                      {r.item.definition}
                      {r.mistakes > 0 && <span style={{ color: 'var(--bad)', fontWeight: 800 }}> · {r.mistakes}×</span>}
                    </span>
                  </div>
                ))}
            </div>
          </>
        )}
        <div className="row">
          {!empty && (
            <button className="btn primary big" onClick={onAgain} autoFocus>
              {session.mode === 'learn' ? 'Learn more' : 'Go again'}
            </button>
          )}
          <button className="btn big" onClick={() => go(exitTo)}>
            Back to {course.name}
          </button>
        </div>
      </div>
    </div>
  );
}
