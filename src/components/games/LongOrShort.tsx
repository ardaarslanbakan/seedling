import { useCallback, useEffect, useRef, useState } from 'react';
import type { Item } from '../../db';
import { playItem } from '../../audio';
import { LENGTH_POINTS } from '../../games';
import { Speaker } from '../icons';
import { GameTop, type PlayProps } from './parts';

export function LongOrShort({ loaded, onMistake, onFinish, onExit }: PlayProps) {
  const { course, length: questions } = loaded;
  const [n, setN] = useState(0);
  const [choice, setChoice] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const missed = useRef<Item[]>([]);
  const q = questions[n];
  const right = choice === q.answer;

  useEffect(() => {
    playItem(course, q.item);
  }, [course, q]);

  const next = useCallback(() => {
    if (n + 1 < questions.length) {
      setN(n + 1);
      setChoice(null);
    } else {
      onFinish({ score, points: score * LENGTH_POINTS, detail: `of ${questions.length} right`, missed: missed.current });
    }
  }, [n, questions.length, score, onFinish]);

  const choose = useCallback(
    (o: string) => {
      if (choice) return;
      setChoice(o);
      if (o === q.answer) setScore((s) => s + 1);
      else {
        missed.current.push(q.item);
        onMistake(q.item);
        playItem(course, q.item);
      }
    },
    [choice, q, course, onMistake],
  );

  // A right answer moves on by itself; after a wrong one there's time to compare and listen again.
  useEffect(() => {
    if (!right) return;
    const t = setTimeout(next, 1100);
    return () => clearTimeout(t);
  }, [right, next]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const i = Number(e.key) - 1;
      if (!choice && q.options[i]) choose(q.options[i]);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [choice, q, choose]);

  return (
    <div className="session">
      <GameTop fraction={n / questions.length} score={`${n + 1} / ${questions.length}`} onExit={onExit} />
      <div className="session-body">
        <div className="card prompt-card">
          <div className="prompt-kind">Which spelling do you hear?</div>
          <button className="btn big" aria-label="Play again" onClick={() => playItem(course, q.item)} style={{ padding: 24, borderRadius: 999 }}>
            <Speaker width={40} height={40} />
          </button>
          <div className="muted" style={{ minHeight: 24 }}>{choice ? q.item.definition : ''}</div>
        </div>
        <div className="length-options">
          {q.options.map((o, i) => (
            <button
              key={o}
              className={`btn option ${choice ? (o === q.answer ? 'right' : o === choice ? 'wrong' : '') : ''}`}
              disabled={!!choice && o !== q.answer && o !== choice}
              lang={course.wordLang || undefined}
              onClick={() => choose(o)}
            >
              <kbd>{i + 1}</kbd>
              <span>{o}</span>
            </button>
          ))}
        </div>
        {choice && !right && (
          <div className="feedback wrong" role="status">
            <div className="head">It was {q.answer}</div>
            <div className="row">
              <button className="btn small" onClick={() => playItem(course, q.item)}>
                <Speaker /> Listen again
              </button>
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
