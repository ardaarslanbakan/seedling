import { useCallback, useEffect, useRef, useState } from 'react';
import type { Item } from '../../db';
import { TRUTH_POINTS, TRUTH_SECONDS, truthQuestion } from '../../games';
import { GameTop, NAMES, useCountdown, type PlayProps } from './parts';

const SWIPE = 60;

export function TrueOrFalse({ loaded, onMistake, onFinish, onExit }: PlayProps) {
  const { words, pool, course } = loaded;
  const [n, setN] = useState(0);
  const [q, setQ] = useState(() => truthQuestion(words[0], pool));
  const [said, setSaid] = useState<boolean | null>(null);
  const [score, setScore] = useState(0);
  const [drag, setDrag] = useState(0);
  const start = useRef<number | null>(null);
  const missed = useRef(new Map<string, Item>());
  const ended = useRef(false);
  const left = useCountdown(TRUTH_SECONDS);
  const right = said === null ? null : said === q.truth;

  useEffect(() => {
    if (left > 0 || ended.current) return;
    ended.current = true;
    onFinish({ score, points: score * TRUTH_POINTS, detail: 'right', missed: [...missed.current.values()] });
  }, [left, score, onFinish]);

  const answer = useCallback(
    (a: boolean) => {
      if (said !== null || left <= 0) return;
      setSaid(a);
      if (a === q.truth) setScore((s) => s + 1);
      else if (!missed.current.has(q.item.id)) {
        missed.current.set(q.item.id, q.item);
        onMistake(q.item);
      }
    },
    [said, left, q, onMistake],
  );

  useEffect(() => {
    if (said === null) return;
    // Wrong answers stay up long enough to read the real meaning.
    const t = setTimeout(
      () => {
        setN(n + 1);
        setQ(truthQuestion(words[(n + 1) % words.length], pool));
        setSaid(null);
      },
      right ? 250 : 1500,
    );
    return () => clearTimeout(t);
  }, [said, right, n, words, pool]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') answer(true);
      if (e.key === 'ArrowLeft') answer(false);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [answer]);

  const release = () => {
    if (start.current !== null && Math.abs(drag) > SWIPE) answer(drag > 0);
    start.current = null;
    setDrag(0);
  };

  return (
    <div className="session">
      <GameTop fraction={left / (TRUTH_SECONDS * 1000)} low={left < 8000} score={score} onExit={onExit} />
      <div className="session-body">
        <div className="game-head">
          <h2>{NAMES.truth}</h2>
          <span className="faint">{Math.ceil(left / 1000)} seconds left</span>
        </div>
        <div
          className={`card prompt-card truth-card ${right === null ? '' : right ? 'right' : 'wrong'}`}
          style={{ transform: drag ? `translateX(${drag}px) rotate(${drag / 25}deg)` : undefined }}
          onPointerDown={(e) => {
            start.current = e.clientX;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => start.current !== null && said === null && setDrag(e.clientX - start.current)}
          onPointerUp={release}
          onPointerCancel={() => {
            start.current = null;
            setDrag(0);
          }}
        >
          <div className="prompt-text" lang={course.wordLang || undefined}>
            {q.item.word}
          </div>
          <div className="present-def">{q.shown}</div>
          <div className="muted" role="status" style={{ minHeight: 48 }}>
            {right === false && (q.truth ? 'That one was true' : `No, it means: ${q.item.definition}`)}
          </div>
        </div>
        <div className="truth-buttons">
          <button className="btn big" disabled={said !== null} onClick={() => answer(false)}>
            False
          </button>
          <button className="btn big" disabled={said !== null} onClick={() => answer(true)}>
            True
          </button>
        </div>
        <p className="faint" style={{ margin: 0, textAlign: 'center' }}>
          Or swipe the card: left for false, right for true
        </p>
      </div>
    </div>
  );
}
