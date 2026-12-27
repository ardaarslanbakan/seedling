import { useEffect, useMemo, useRef, useState } from 'react';
import type { Item } from '../../db';
import { specialChars } from '../../answer';
import { cellsOf, CROSSWORD_POINTS, type Placed } from '../../games';
import { GameTop, NAMES, type PlayProps } from './parts';

/**
 * Every square's input holds just this invisible character, and the letter is drawn separately. That way
 * each key press is a change the browser reports, even the same letter again or backspace on a phone.
 */
const BLANK = '\u200b';

export function CrosswordGame({ loaded, onMistake, onFinish, onExit }: PlayProps) {
  const { course } = loaded;
  const cw = loaded.crossword!;
  const [letters, setLetters] = useState<Record<string, string>>({});
  const [active, showActive] = useState<{ word: Placed; cell: string }>(() => ({ word: cw.placed[0], cell: cellsOf(cw.placed[0])[0] }));
  // Focusing a square fires its focus handler before the next render, so handlers read the selection from here.
  const now = useRef(active);
  const setActive = (a: { word: Placed; cell: string }) => {
    now.current = a;
    showActive(a);
  };
  const [bad, setBad] = useState<Set<string>>(new Set());
  const [helped, setHelped] = useState<Set<string>>(new Set());
  const [note, setNote] = useState('');
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const ended = useRef(false);

  const wordsAt = useMemo(() => {
    const m = new Map<string, Placed[]>();
    for (const p of cw.placed) for (const k of cellsOf(p)) m.set(k, [...(m.get(k) ?? []), p]);
    return m;
  }, [cw]);
  const numbers = useMemo(() => new Map(cw.placed.map((p) => [`${p.row},${p.col}`, p.number])), [cw]);
  const keys = useMemo(() => specialChars(cw.placed.map((p) => p.word)), [cw]);
  const total = cw.cells.size;
  const correct = [...cw.cells].filter(([k, l]) => letters[k] === l).length;
  const activeCells = new Set(cellsOf(active.word));

  const finish = () => {
    if (ended.current) return;
    ended.current = true;
    // A word counts if it's right and none of its letters were revealed.
    const missed: Item[] = [];
    let score = 0;
    for (const p of cw.placed) {
      const cells = cellsOf(p);
      if (cells.every((k) => letters[k] === cw.cells.get(k) && !helped.has(k))) score++;
      else {
        missed.push(p.item);
        onMistake(p.item);
      }
    }
    onFinish({ score, points: score * CROSSWORD_POINTS, detail: `of ${cw.placed.length} words without help`, missed });
  };

  useEffect(() => {
    if (correct < total) return;
    const t = setTimeout(finish, 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [correct, total]);

  const focus = (cell: string) => inputs.current.get(cell)?.focus({ preventScroll: true });
  const select = (word: Placed, cell = cellsOf(word).find((k) => !letters[k]) ?? cellsOf(word)[0]) => {
    setActive({ word, cell });
    focus(cell);
  };
  const step = (by: number) => {
    const { word, cell } = now.current;
    const cells = cellsOf(word);
    const to = cells[cells.indexOf(cell) + by];
    if (to) select(word, to);
  };

  const write = (cell: string, letter: string) => {
    setNote('');
    setLetters((l) => ({ ...l, [cell]: letter }));
    setBad((b) => {
      const n = new Set(b);
      n.delete(cell);
      return n;
    });
  };
  const type = (text: string) => {
    const letter = [...text.toLowerCase().normalize('NFC')].filter((c) => /\p{L}/u.test(c)).pop();
    if (!letter) {
      if (!text) write(now.current.cell, '');
      return;
    }
    write(now.current.cell, letter);
    step(1);
  };

  const tapCell = (cell: string) => {
    const here = wordsAt.get(cell)!;
    // Tapping the current square again switches between across and down.
    const word = cell === active.cell && here.length > 1 ? here.find((w) => w !== active.word)! : here.includes(active.word) ? active.word : here[0];
    setActive({ word, cell });
  };

  const check = () => {
    const wrong = [...cw.cells].filter(([k, l]) => letters[k] && letters[k] !== l).map(([k]) => k);
    setBad(new Set(wrong));
    setNote(wrong.length ? `${wrong.length} wrong ${wrong.length === 1 ? 'letter' : 'letters'}` : 'All good so far');
  };
  const reveal = () => {
    setHelped((h) => new Set(h).add(active.cell));
    write(active.cell, cw.cells.get(active.cell)!);
    step(1);
    focus(now.current.cell);
  };

  const clues = (down: boolean) => (
    <div>
      <h3>{down ? 'Down' : 'Across'}</h3>
      {cw.placed
        .filter((p) => p.down === down)
        .map((p) => {
          const solved = cellsOf(p).every((k) => letters[k] === cw.cells.get(k));
          return (
            <button key={p.item.id} className={`clue ${p === active.word ? 'active' : ''} ${solved ? 'solved' : ''}`} onClick={() => select(p)}>
              <b>{p.number}</b>
              <span>
                {p.item.definition} <span className="faint">({p.word.length})</span>
              </span>
            </button>
          );
        })}
    </div>
  );

  return (
    <div className="session">
      <GameTop fraction={correct / total} score={`${correct} / ${total}`} onExit={onExit} />
      <div className="session-body" style={{ gap: 14 }}>
        <h2 className="visually-hidden">{NAMES.crossword}</h2>
        <div className="clue-bar" aria-live="polite">
          <b>
            {active.word.number} {active.word.down ? 'down' : 'across'}
          </b>{' '}
          {active.word.item.definition}
        </div>
        <div className="crossword" lang={course.wordLang || undefined} style={{ gridTemplateColumns: `repeat(${cw.cols}, minmax(0, 44px))` }}>
          {Array.from({ length: cw.rows * cw.cols }, (_, i) => {
            const k = `${Math.floor(i / cw.cols)},${i % cw.cols}`;
            if (!cw.cells.has(k)) return <div key={k} />;
            const cls = [activeCells.has(k) && 'in-word', k === active.cell && 'current', bad.has(k) && 'wrong', helped.has(k) && 'helped'].filter(Boolean).join(' ');
            const w = wordsAt.get(k)![0];
            return (
              <div key={k} className={`cw-cell ${cls}`}>
                {numbers.has(k) && <small>{numbers.get(k)}</small>}
                <span aria-hidden="true">{letters[k]}</span>
                <input
                  ref={(el) => void (el ? inputs.current.set(k, el) : inputs.current.delete(k))}
                  value={BLANK}
                  aria-label={`${w.number} ${w.down ? 'down' : 'across'}, letter ${cellsOf(w).indexOf(k) + 1}: ${letters[k] || 'empty'}`}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  onPointerDown={() => tapCell(k)}
                  onFocus={(e) => {
                    const { word, cell } = now.current;
                    const here = wordsAt.get(k)!;
                    if (k !== cell) setActive({ word: here.includes(word) ? word : here[0], cell: k });
                    e.target.setSelectionRange(1, 1);
                  }}
                  onChange={(e) => type(e.target.value)}
                  onKeyDown={(e) => {
                    const move = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
                    if (move) {
                      e.preventDefault();
                      const wantsDown = e.key === 'ArrowDown' || e.key === 'ArrowUp';
                      const other = wordsAt.get(k)!.find((x) => x.down === wantsDown);
                      if (active.word.down === wantsDown) step(move);
                      else if (other) setActive({ word: other, cell: k });
                    } else if (e.key === 'Backspace') {
                      e.preventDefault();
                      if (letters[k]) write(k, '');
                      else step(-1);
                    }
                  }}
                />
              </div>
            );
          })}
        </div>
        <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
          {keys.map((c) => (
            // Keep focus in the grid so the phone's keyboard stays open.
            <button key={c} className="btn small" onPointerDown={(e) => e.preventDefault()} onClick={() => type(c)}>
              {c}
            </button>
          ))}
          <button className="btn small" onPointerDown={(e) => e.preventDefault()} onClick={reveal}>
            Reveal letter
          </button>
          <button className="btn small" onPointerDown={(e) => e.preventDefault()} onClick={check}>
            Check
          </button>
        </div>
        <div className="faint" role="status" style={{ textAlign: 'center', minHeight: 20 }}>
          {correct === total ? 'Solved!' : note}
        </div>
        <div className="clues">
          {clues(false)}
          {clues(true)}
        </div>
        <button className="btn ghost small" style={{ alignSelf: 'center' }} onClick={finish}>
          Finish here
        </button>
      </div>
    </div>
  );
}
