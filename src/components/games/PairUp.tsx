import { useCallback, useEffect, useRef, useState } from 'react';
import type { Item } from '../../db';
import { canPlay, playItem } from '../../audio';
import { shuffle } from '../../session';
import { nextBoard, PAIR_POINTS, PAIRS_SECONDS } from '../../games';
import { GameTop, NAMES, useCountdown, type PlayProps } from './parts';

type Side = 'word' | 'meaning';
interface Pick {
  side: Side;
  id: string;
}

export function PairUp({ loaded, onMistake, onFinish, onExit }: PlayProps) {
  const { words, course } = loaded;
  const queue = useRef<Item[]>(words);
  const deal = useCallback(() => {
    const n = nextBoard(queue.current);
    queue.current = n.queue;
    return { left: shuffle(n.board), right: shuffle(n.board) };
  }, []);
  const [board, setBoard] = useState(deal);
  const [picked, setPicked] = useState<Pick | null>(null);
  const [matched, setMatched] = useState<Set<string>>(new Set());
  const [wrong, setWrong] = useState<[Pick, Pick] | null>(null);
  const [score, setScore] = useState(0);
  const left = useCountdown(PAIRS_SECONDS);
  const missed = useRef(new Map<string, Item>());
  const ended = useRef(false);

  useEffect(() => {
    if (left > 0 || ended.current) return;
    ended.current = true;
    onFinish({ score, points: score * PAIR_POINTS, detail: score === 1 ? 'pair matched' : 'pairs matched', missed: [...missed.current.values()] });
  }, [left, score, onFinish]);

  useEffect(() => {
    if (!wrong) return;
    const t = setTimeout(() => setWrong(null), 450);
    return () => clearTimeout(t);
  }, [wrong]);

  useEffect(() => {
    if (matched.size < board.left.length) return;
    const t = setTimeout(() => {
      setBoard(deal());
      setMatched(new Set());
    }, 350);
    return () => clearTimeout(t);
  }, [matched, board, deal]);

  const tap = (side: Side, item: Item) => {
    if (left <= 0 || wrong || matched.has(item.id)) return;
    if (!picked || picked.side === side) {
      setPicked(picked?.id === item.id ? null : { side, id: item.id });
      return;
    }
    setPicked(null);
    if (picked.id === item.id) {
      setMatched(new Set(matched).add(item.id));
      setScore(score + 1);
      if (canPlay(course, item)) playItem(course, item);
      return;
    }
    setWrong([picked, { side, id: item.id }]);
    const wordId = side === 'word' ? item.id : picked.id;
    const word = board.left.find((i) => i.id === wordId)!;
    if (!missed.current.has(wordId)) onMistake(word); // once per word per game
    missed.current.set(wordId, word);
  };

  const tile = (side: Side, item: Item) => {
    const is = (p: Pick | null | undefined) => p?.side === side && p.id === item.id;
    const cls = matched.has(item.id) ? 'matched' : is(wrong?.[0]) || is(wrong?.[1]) ? 'wrong' : is(picked) ? 'picked' : '';
    return (
      <button
        key={side + item.id}
        className={`btn pair-tile ${side} ${cls}`}
        disabled={matched.has(item.id)}
        aria-pressed={is(picked)}
        lang={side === 'word' ? course.wordLang || undefined : undefined}
        onClick={() => tap(side, item)}
      >
        <span>{side === 'word' ? item.word : item.definition}</span>
      </button>
    );
  };

  return (
    <div className="session">
      <GameTop fraction={left / (PAIRS_SECONDS * 1000)} low={left < 10_000} score={score} onExit={onExit} />
      <div className="session-body">
        <div className="game-head">
          <h2>{NAMES.pairs}</h2>
          <span className="faint">{Math.ceil(left / 1000)} seconds left</span>
        </div>
        <div className="pair-board">
          <div>{board.left.map((i) => tile('word', i))}</div>
          <div>{board.right.map((i) => tile('meaning', i))}</div>
        </div>
      </div>
    </div>
  );
}
