import { useRef, useState } from 'react';
import type { Item } from '../../db';
import { canPlay, playItem } from '../../audio';
import { BUILDER_POINTS } from '../../games';
import { GameTop, type PlayProps } from './parts';

export function WordBuilder({ loaded, onMistake, onFinish, onExit }: PlayProps) {
  const { course, builder } = loaded;
  const [n, setN] = useState(0);
  const [chosen, setChosen] = useState<Item[]>([]);
  const [score, setScore] = useState(0);
  const missed = useRef<Item[]>([]);
  const q = builder[n];
  const done = chosen.length === 2;
  const isRight = (c: Item[]) => c[0].word.toLowerCase() + c[1].word.toLowerCase() === q.item.word.toLowerCase();
  const right = done && isRight(chosen);

  const tap = (t: Item) => {
    if (done) return;
    const now = [...chosen, t];
    setChosen(now);
    if (now.length < 2) return;
    if (isRight(now)) setScore(score + 1);
    else {
      missed.current.push(q.item);
      onMistake(q.item);
    }
    if (canPlay(course, q.item)) playItem(course, q.item);
  };

  const next = () => {
    if (n + 1 < builder.length) {
      setN(n + 1);
      setChosen([]);
    } else onFinish({ score, points: score * BUILDER_POINTS, detail: `of ${builder.length} built`, missed: missed.current });
  };

  return (
    <div className="session">
      <GameTop fraction={n / builder.length} score={`${n + 1} / ${builder.length}`} onExit={onExit} />
      <div className="session-body">
        <div className="card prompt-card">
          <div className="prompt-kind">Build the word for</div>
          <div className="prompt-text">{q.item.definition}</div>
        </div>
        <div className="builder-slots" lang={course.wordLang || undefined}>
          {[0, 1].map((i) => (
            <button key={i} className={`btn builder-slot ${done ? (right ? 'right' : 'wrong') : ''}`} disabled={!chosen[i] || done} onClick={() => setChosen(chosen.filter((_, k) => k !== i))}>
              {chosen[i]?.word ?? (i === 0 ? 'First part' : 'Second part')}
            </button>
          ))}
        </div>
        {!done ? (
          <div className="tiles" lang={course.wordLang || undefined}>
            {q.tiles.map((t) => (
              <button key={t.id} className="btn builder-tile" onClick={() => tap(t)}>
                {t.word}
              </button>
            ))}
          </div>
        ) : (
          <div className={`feedback ${right ? 'right' : 'wrong'}`} role="status">
            <div className="faint">{right ? 'Yes!' : 'Not quite. It is'}</div>
            <div className="answer">{q.item.word}</div>
            <div className="muted">
              {q.parts[0].word} ({q.parts[0].definition}) + {q.parts[1].word} ({q.parts[1].definition})
            </div>
            <div className="row">
              <div className="spacer" />
              <button className="btn primary" onClick={next} autoFocus>
                Continue
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
