import { useEffect, useState } from 'react';
import type { Course, Item, Progress } from '../../db';
import type { BuilderQuestion, Crossword, GameId, LengthQuestion } from '../../games';
import { Close } from '../icons';

export const NAMES: Record<GameId, string> = {
  pairs: 'Pair up',
  length: 'Long or short?',
  truth: 'True or false',
  spell: 'Listen and spell',
  leaves: 'Falling leaves',
  builder: 'Word builder',
  crossword: 'Crossword',
};

export interface Loaded {
  course: Course;
  progress: Map<string, Progress>;
  /** Words to play with, in order. */
  words: Item[];
  /** Everything that can serve as a wrong answer. */
  pool: Item[];
  length: LengthQuestion[];
  builder: BuilderQuestion[];
  crossword: Crossword | null;
}

export interface Result {
  score: number;
  points: number;
  detail: string;
  missed: Item[];
}

export interface PlayProps {
  loaded: Loaded;
  onMistake: (i: Item) => void;
  onFinish: (r: Result) => void;
  onExit: () => void;
}

/** Milliseconds left. Steps are capped, so the clock all but stops while the app is in the background. */
export function useCountdown(seconds: number) {
  const [left, setLeft] = useState(seconds * 1000);
  useEffect(() => {
    let last = performance.now();
    const t = setInterval(() => {
      const now = performance.now();
      const step = Math.min(now - last, 250);
      last = now;
      setLeft((l) => Math.max(0, l - step));
    }, 100);
    return () => clearInterval(t);
  }, []);
  return left;
}

export function GameTop({ fraction, low, score, onExit }: { fraction: number; low?: boolean; score: number | string; onExit: () => void }) {
  return (
    <div className="session-top">
      <button className="btn ghost small" onClick={onExit} aria-label="Quit game">
        <Close />
      </button>
      <div className="bar">
        <span style={{ width: `${fraction * 100}%`, background: low ? 'var(--bad)' : undefined }} />
      </div>
      <div className="score">{score}</div>
    </div>
  );
}
