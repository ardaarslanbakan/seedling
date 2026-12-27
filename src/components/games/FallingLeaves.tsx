import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { Item } from '../../db';
import { checkAnswer } from '../../answer';
import { LEAF_LIVES, LEAF_POINTS, leafFall, leafGap } from '../../games';
import { Heart } from '../icons';
import { GameTop, NAMES, type PlayProps } from './parts';

interface FallingLeaf {
  id: number;
  item: Item;
  /** 0 = just appeared, 1 = landed. */
  y: number;
  /** Left edge, as a share of the free width. */
  x: number;
  seconds: number;
}

/** "to understand" can be typed as just "understand". */
const shortForms = (item: Item) => [
  ...(item.defAlts ?? []),
  ...item.definition.split(/[,;/]/).map((d) => d.trim().replace(/^(to|the|an?)\s+/i, '')),
];

export function FallingLeaves({ loaded, onMistake, onFinish, onExit }: PlayProps) {
  const { words, course } = loaded;
  const [started, setStarted] = useState(false);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [height, setHeight] = useState(360);
  const [, redraw] = useReducer((x: number) => x + 1, 0);
  const input = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<number, HTMLDivElement>());
  const game = useRef({ leaves: [] as FallingLeaf[], next: 0, wait: 0, score: 0, lives: LEAF_LIVES, missed: new Map<string, Item>(), over: false });

  // Keep the whole field above the phone's keyboard.
  useEffect(() => {
    const fit = () => {
      const top = field.current?.getBoundingClientRect().top ?? 200;
      setHeight(Math.max(180, Math.min(460, (window.visualViewport?.height ?? window.innerHeight) - top - 12)));
    };
    fit();
    window.visualViewport?.addEventListener('resize', fit);
    window.addEventListener('resize', fit);
    return () => {
      window.visualViewport?.removeEventListener('resize', fit);
      window.removeEventListener('resize', fit);
    };
  }, [started]);

  const end = useCallback(() => {
    const g = game.current;
    if (g.over) return;
    g.over = true;
    onFinish({ score: g.score, points: g.score * LEAF_POINTS, detail: g.score === 1 ? 'leaf caught' : 'leaves caught', missed: [...g.missed.values()] });
  }, [onFinish]);

  useEffect(() => {
    if (!started) return;
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const g = game.current;
      // Capped, so nothing lands while the app is in the background.
      const dt = Math.min(Math.max(now - last, 0), 100) / 1000;
      last = now;
      g.wait -= dt;
      let changed = false;
      if (g.wait <= 0 || !g.leaves.length) {
        const item = words[g.next % words.length];
        if (!g.leaves.some((l) => l.item.id === item.id)) {
          const prev = g.leaves[g.leaves.length - 1]?.x ?? 0.5;
          g.leaves.push({ id: g.next, item, y: 0, x: (prev + 0.3 + Math.random() * 0.4) % 1, seconds: leafFall(g.score) });
          changed = true;
        }
        g.next++;
        g.wait = leafGap(g.score);
      }
      for (const l of g.leaves) {
        l.y += dt / l.seconds;
        const el = els.current.get(l.id);
        if (el) el.style.transform = position(l, field.current, el);
      }
      const landed = g.leaves.filter((l) => l.y >= 1);
      if (landed.length) {
        g.leaves = g.leaves.filter((l) => l.y < 1);
        for (const l of landed) {
          g.lives--;
          if (!g.missed.has(l.item.id)) onMistake(l.item);
          g.missed.set(l.item.id, l.item);
          setNote(`${l.item.word} = ${l.item.definition}`);
        }
        changed = true;
      }
      if (changed) redraw();
      if (g.lives <= 0) end();
      else raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [started, words, onMistake, end]);

  /** Exact answers count as you type; Enter also forgives a small typo. */
  const submit = (value: string, forgiving: boolean) => {
    const g = game.current;
    const hit = [...g.leaves]
      .sort((a, b) => b.y - a.y)
      .find((l) => {
        const v = checkAnswer(value, l.item.definition, shortForms(l.item));
        return v === 'correct' || (forgiving && v !== 'wrong');
      });
    if (!hit) return false;
    g.leaves = g.leaves.filter((l) => l !== hit);
    g.score++;
    setText('');
    setNote('');
    redraw();
    return true;
  };

  const g = game.current;
  return (
    <div className="session">
      <GameTop fraction={g.lives / LEAF_LIVES} low={g.lives === 1} score={g.score} onExit={onExit} />
      <div className="session-body" style={{ gap: 12 }}>
        <div className="game-head">
          <h2>{NAMES.leaves}</h2>
          <span className="lives" role="img" aria-label={`${g.lives} lives left`}>
            {Array.from({ length: LEAF_LIVES }, (_, i) => (
              <Heart key={i} filled={i < g.lives} />
            ))}
          </span>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!submit(text, true)) input.current?.select();
          }}
        >
          <input
            ref={input}
            className="input type-input"
            value={text}
            placeholder={`Type the ${course.defLabel === 'Meaning' ? 'meaning' : course.defLabel}`}
            aria-label="Meaning of a falling word"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="go"
            onChange={(e) => {
              setText(e.target.value);
              if (started) submit(e.target.value, false);
            }}
          />
        </form>
        <div className="leaf-field" ref={field} style={{ height }}>
          {g.leaves.map((l) => (
            <div
              key={l.id}
              className={`falling-leaf ${l.y > 0.7 ? 'late' : ''}`}
              lang={course.wordLang || undefined}
              ref={(el) => {
                if (!el) return void els.current.delete(l.id);
                els.current.set(l.id, el);
                el.style.transform = position(l, field.current, el);
              }}
            >
              {l.item.word}
            </div>
          ))}
          {!started && (
            <div className="leaf-start">
              <p>Type what each word means before its leaf reaches the ground. Three leaves on the ground and it's over.</p>
              <button
                className="btn primary big"
                onClick={() => {
                  input.current?.focus(); // inside the tap, so phones open the keyboard
                  setStarted(true);
                }}
              >
                Start
              </button>
            </div>
          )}
          <div className="leaf-note" role="status">
            {note}
          </div>
        </div>
      </div>
    </div>
  );
}

function position(l: FallingLeaf, field: HTMLDivElement | null, el: HTMLElement) {
  const w = (field?.clientWidth ?? 300) - el.offsetWidth - 16;
  const h = (field?.clientHeight ?? 300) - el.offsetHeight - 28;
  const sway = Math.sin(l.y * 9 + l.id);
  return `translate(${8 + Math.max(0, w) * l.x + sway * 6}px, ${h * l.y}px) rotate(${sway * 3}deg)`;
}
