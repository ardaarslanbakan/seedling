import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Item } from '../../db';
import { playItem } from '../../audio';
import { scramble, SPELL_POINTS } from '../../games';
import { Speaker } from '../icons';
import { GameTop, type PlayProps } from './parts';

export function ListenAndSpell({ loaded, onMistake, onFinish, onExit }: PlayProps) {
  const { course, words } = loaded;
  const [n, setN] = useState(0);
  const item = words[n];
  const answer = item.word.toLowerCase().normalize('NFC');
  const letters = useMemo(() => scramble(answer), [answer]);
  const [placed, setPlaced] = useState<number[]>([]);
  const [score, setScore] = useState(0);
  const missed = useRef<Item[]>([]);
  const done = placed.length === letters.length;
  const right = done && placed.map((i) => letters[i]).join('') === answer;

  useEffect(() => {
    playItem(course, item);
  }, [course, item]);

  const next = useCallback(() => {
    if (n + 1 < words.length) {
      setPlaced([]);
      setN(n + 1);
    } else onFinish({ score, points: score * SPELL_POINTS, detail: `of ${words.length} spelled right`, missed: missed.current });
  }, [n, words.length, score, onFinish]);

  const put = useCallback(
    (i: number) => {
      if (done || placed.includes(i)) return;
      const now = [...placed, i];
      setPlaced(now);
      if (now.length < letters.length) return;
      if (now.map((k) => letters[k]).join('') === answer) setScore((s) => s + 1);
      else {
        missed.current.push(item);
        onMistake(item);
      }
      playItem(course, item);
    },
    [done, placed, letters, answer, item, course, onMistake],
  );

  useEffect(() => {
    if (!right) return;
    const t = setTimeout(next, 1200);
    return () => clearTimeout(t);
  }, [right, next]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (done || e.metaKey || e.ctrlKey) return;
      if (e.key === 'Backspace') setPlaced((p) => p.slice(0, -1));
      const i = letters.findIndex((l, k) => l === e.key.toLowerCase() && !placed.includes(k));
      if (i >= 0) put(i);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [done, letters, placed, put]);

  return (
    <div className="session">
      <GameTop fraction={n / words.length} score={`${n + 1} / ${words.length}`} onExit={onExit} />
      <div className="session-body">
        <div className="card prompt-card">
          <div className="prompt-kind">Spell what you hear</div>
          <button className="btn big" aria-label="Play again" onClick={() => playItem(course, item)} style={{ padding: 24, borderRadius: 999 }}>
            <Speaker width={40} height={40} />
          </button>
          <div className="muted" style={{ minHeight: 24 }}>
            {done ? item.definition : ''}
          </div>
        </div>
        <div className="letters" aria-label="Your spelling" lang={course.wordLang || undefined}>
          {letters.map((_, slot) => {
            const i = placed[slot];
            const cls = done ? (right ? 'right' : letters[i] === answer[slot] ? 'right' : 'wrong') : '';
            return (
              <button key={slot} className={`letter slot ${cls}`} disabled={i === undefined || done} onClick={() => setPlaced((p) => p.filter((_, k) => k !== slot))}>
                {i === undefined ? '' : letters[i]}
              </button>
            );
          })}
        </div>
        {!done && (
          <div className="letters" lang={course.wordLang || undefined}>
            {letters.map((l, i) => (
              <button key={i} className="btn letter" style={{ visibility: placed.includes(i) ? 'hidden' : undefined }} onClick={() => put(i)}>
                {l}
              </button>
            ))}
          </div>
        )}
        {done && !right && (
          <div className="feedback wrong" role="status">
            <div className="head">It's spelled {answer}</div>
            <div className="row">
              <button className="btn small" onClick={() => playItem(course, item)}>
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
