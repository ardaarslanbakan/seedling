import type { Item, Progress } from './db';
import { DIFFICULT_AT, isDue } from './srs';
import { normalize } from './answer';
import { meaningKey } from './import/table';
import { shuffle } from './session';

/**
 * Rules for the practice games. Games only use words you've already learned and never touch the
 * review schedule: a mistake can mark a word as difficult, but `step`, `due` and `lastSeen` stay put.
 */

export const GAME_IDS = ['pairs', 'length', 'truth', 'spell', 'leaves', 'builder', 'crossword'] as const;
export type GameId = (typeof GAME_IDS)[number];

export const PAIRS_PER_BOARD = 5;
export const PAIRS_SECONDS = 60;
export const LENGTH_QUESTIONS = 10;
export const PAIR_POINTS = 2;
export const LENGTH_POINTS = 5;

/** Learned words, with about half the places going to difficult and due words first. */
export function pickWords(items: Item[], progress: Map<string, Progress>, n: number, now = Date.now()): Item[] {
  const learned = shuffle(items.filter((i) => progress.get(i.id)?.planted && !progress.get(i.id)?.ignored));
  const rank = (i: Item) => {
    const p = progress.get(i.id);
    return p?.difficult ? 0 : isDue(p, now) ? 1 : 2;
  };
  const wanted = learned.filter((i) => rank(i) < 2).sort((a, b) => rank(a) - rank(b));
  const first = wanted.slice(0, Math.ceil(n / 2));
  const taken = new Set(first.map((i) => i.id));
  return shuffle([...first, ...learned.filter((i) => !taken.has(i.id)).slice(0, n - first.length)]);
}

/** Record a mistake made in a game without changing when the word is next reviewed. */
export function gameMistake(p: Progress): Progress {
  const recentWrong = p.recentWrong + 1;
  return { ...p, wrong: p.wrong + 1, recentWrong, difficult: p.difficult || recentWrong >= DIFFICULT_AT };
}

/** "ship, boat" -> ["ship", "boat"], for telling whether two meanings overlap. */
export const meaningParts = (definition: string) => definition.split(/[,;/]/).map(meaningKey).filter(Boolean);

const plainWord = (w: string) => w.toLowerCase().normalize('NFC');

/* ---------- Pair up ---------- */

/**
 * The next board: `size` words whose words and meanings are all different, so every tile has exactly
 * one partner. Takes from the front of `queue` and moves used words to the back.
 */
export function nextBoard(queue: Item[], size = PAIRS_PER_BOARD): { board: Item[]; queue: Item[] } {
  const words = new Set<string>();
  const meanings = new Set<string>();
  const board: Item[] = [];
  const rest: Item[] = [];
  for (const it of queue) {
    const w = normalize(it.word);
    // "ship, boat" and "boat" would be ambiguous side by side, so compare each part.
    const ms = meaningParts(it.definition);
    if (board.length < size && w && ms.length && !words.has(w) && !ms.some((m) => meanings.has(m))) {
      board.push(it);
      words.add(w);
      ms.forEach((m) => meanings.add(m));
    } else rest.push(it);
  }
  return { board, queue: [...rest, ...board] };
}

/* ---------- Long or short? (Finnish sound length) ---------- */

const VOWELS = 'aeiouyäöå';
/** Consonants Finnish commonly has both short and long. */
const LENGTHENS = 'kptslmnr';
const isVowel = (c: string | undefined) => !!c && VOWELS.includes(c);

/** Every spelling that differs from `word` by one sound being long instead of short, or the reverse. */
export function lengthVariants(word: string): string[] {
  const w = word.toLowerCase().normalize('NFC');
  if (!/^[a-zäöå]{3,14}$/.test(w)) return [];
  const out = new Set<string>();
  for (let i = 0; i < w.length; ) {
    let end = i + 1;
    while (w[end] === w[i]) end++;
    const run = end - i;
    const before = w[i - 1];
    const after = w[end];
    const swap = (s: string) => out.add(w.slice(0, i) + s + w.slice(end));
    if (isVowel(w[i])) {
      // Leave diphthongs alone: "tie" -> "tiie" isn't a spelling Finnish has.
      if (run === 2) swap(w[i]);
      else if (run === 1 && !isVowel(before) && !isVowel(after)) swap(w[i] + w[i]);
    } else if (LENGTHENS.includes(w[i]) && isVowel(before) && isVowel(after)) {
      if (run === 2) swap(w[i]);
      else if (run === 1) swap(w[i] + w[i]);
    }
    i = end;
  }
  out.delete(w);
  return [...out];
}

export interface LengthQuestion {
  item: Item;
  answer: string;
  options: string[];
}

/** One right spelling and two wrong ones. Real words from the course make the best wrong answers. */
export function lengthQuestion(item: Item, realWords: Set<string>): LengthQuestion | null {
  const answer = item.word.toLowerCase().normalize('NFC');
  const variants = shuffle(lengthVariants(answer));
  if (variants.length < 2) return null;
  const real = variants.filter((v) => realWords.has(v));
  const wrong = [...real, ...variants.filter((v) => !realWords.has(v))].slice(0, 2);
  return { item, answer, options: shuffle([answer, ...wrong]) };
}

export function lengthQuestions(words: Item[], allItems: Item[], n = LENGTH_QUESTIONS): LengthQuestion[] {
  const real = new Set(allItems.map((i) => i.word.toLowerCase().normalize('NFC')));
  const seen = new Set<string>();
  const out: LengthQuestion[] = [];
  for (const it of words) {
    if (out.length >= n) break;
    const q = lengthQuestion(it, real);
    if (!q || seen.has(q.answer)) continue;
    seen.add(q.answer);
    out.push(q);
  }
  return out;
}

export const hasLengthGame = (lang?: string) => !!lang && /^fi\b/i.test(lang);

/* ---------- True or false ---------- */

export const TRUTH_SECONDS = 45;
export const TRUTH_POINTS = 1;

export interface TruthQuestion {
  item: Item;
  shown: string;
  truth: boolean;
}

/** Pairs a word with its own meaning about half the time, otherwise with one that can't also be right. */
export function truthQuestion(item: Item, pool: Item[], truth = Math.random() < 0.5): TruthQuestion {
  if (!truth) {
    // Everything the course says this word can mean, so a second entry for it can't make "false" wrong.
    const w = normalize(item.word);
    const own = new Set(pool.filter((i) => normalize(i.word) === w).concat(item).flatMap((i) => meaningParts(i.definition)));
    const other = shuffle(pool).find((i) => {
      const parts = meaningParts(i.definition);
      return parts.length > 0 && !parts.some((m) => own.has(m));
    });
    if (other) return { item, shown: other.definition, truth: false };
  }
  return { item, shown: item.definition, truth: true };
}

/* ---------- Listen and spell ---------- */

export const SPELL_QUESTIONS = 8;
export const SPELL_POINTS = 4;
export const canSpell = (word: string) => /^\p{L}{3,10}$/u.test(word.normalize('NFC')) && new Set(plainWord(word)).size > 1;

/** The word's letters in a different order. */
export function scramble(word: string): string[] {
  const letters = [...plainWord(word)];
  for (let i = 0; i < 20; i++) {
    const s = shuffle(letters);
    if (s.join('') !== letters.join('')) return s;
  }
  return letters.reverse();
}

/* ---------- Falling leaves ---------- */

export const LEAF_POINTS = 3;
export const LEAF_LIVES = 3;
/** Seconds a leaf takes to land, and seconds between leaves: both shrink as the score grows. */
export const leafFall = (score: number) => Math.max(6, 13 - score * 0.35);
export const leafGap = (score: number) => Math.max(1.7, 4 - score * 0.12);

/* ---------- Word builder ---------- */

export const BUILDER_QUESTIONS = 8;
export const BUILDER_POINTS = 4;
export const BUILDER_TILES = 6;

export interface Compound {
  item: Item;
  parts: [Item, Item];
}

/** Words in the course that are two other course words joined together: jää + kaappi = jääkaappi. */
export function findCompounds(items: Item[]): Compound[] {
  const byWord = new Map<string, Item>();
  for (const i of items) {
    const w = plainWord(i.word);
    if (/^\p{L}{3,}$/u.test(w) && !byWord.has(w)) byWord.set(w, i);
  }
  const out: Compound[] = [];
  for (const [w, item] of byWord) {
    for (let cut = 3; cut <= w.length - 3; cut++) {
      const a = byWord.get(w.slice(0, cut));
      const b = byWord.get(w.slice(cut));
      if (!a || !b) continue;
      // "kokonainen" (whole) ends in the suffix -nainen, not the word for woman.
      if (w.endsWith('nainen') && !/wom[ae]n|female|lady/i.test(item.definition)) continue;
      out.push({ item, parts: [a, b] });
      break;
    }
  }
  return out;
}

export interface BuilderQuestion extends Compound {
  tiles: Item[];
}

export function builderQuestion(c: Compound, pool: Item[], realWords: Set<string>): BuilderQuestion {
  const [a, b] = c.parts.map((p) => plainWord(p.word));
  const tiles: Item[] = [...c.parts];
  if (a === b) tiles.pop();
  for (const cand of shuffle(pool)) {
    if (tiles.length >= BUILDER_TILES) break;
    const w = plainWord(cand.word);
    // A spare tile mustn't make another real compound with either half.
    if (tiles.some((t) => plainWord(t.word) === w) || realWords.has(w + b) || realWords.has(a + w)) continue;
    tiles.push(cand);
  }
  return { ...c, tiles: shuffle(tiles) };
}

/* ---------- Crossword ---------- */

export const CROSSWORD_POINTS = 5;
export const CROSSWORD_SIZE = 10;
export const CROSSWORD_WORDS = 8;
export const canCross = (word: string) => /^\p{L}{3,9}$/u.test(word.normalize('NFC'));

export interface Placed {
  item: Item;
  word: string;
  row: number;
  col: number;
  down: boolean;
  number: number;
}
export interface Crossword {
  rows: number;
  cols: number;
  placed: Placed[];
  /** Solution letters by "row,col". */
  cells: Map<string, string>;
}

export const cellsOf = (p: Pick<Placed, 'word' | 'row' | 'col' | 'down'>) => [...p.word].map((_, i) => `${p.row + (p.down ? i : 0)},${p.col + (p.down ? 0 : i)}`);

function tryCrossword(words: Item[], size: number, target: number): Crossword {
  const cells = new Map<string, string>();
  const placed: Placed[] = [];
  const at = (r: number, c: number) => cells.get(`${r},${c}`);
  /** Crossings if the word fits here, or -1. Words may only touch where they cross. */
  const fit = (w: string, row: number, col: number, down: boolean) => {
    const dr = down ? 1 : 0;
    const dc = down ? 0 : 1;
    if (row < 0 || col < 0 || row + dr * (w.length - 1) >= size || col + dc * (w.length - 1) >= size) return -1;
    if (at(row - dr, col - dc) || at(row + dr * w.length, col + dc * w.length)) return -1;
    let crossings = 0;
    for (let i = 0; i < w.length; i++) {
      const r = row + dr * i;
      const c = col + dc * i;
      const cur = at(r, c);
      if (cur) {
        if (cur !== w[i]) return -1;
        crossings++;
      } else if (at(r + dc, c + dr) || at(r - dc, c - dr)) return -1;
    }
    return crossings === w.length ? -1 : crossings;
  };
  const place = (item: Item, w: string, row: number, col: number, down: boolean) => {
    const p = { item, word: w, row, col, down, number: 0 };
    placed.push(p);
    cellsOf(p).forEach((k, i) => cells.set(k, w[i]));
  };
  for (const item of words) {
    if (placed.length >= target) break;
    const w = plainWord(item.word);
    if (!placed.length) {
      place(item, w, Math.floor(size / 2), Math.floor((size - w.length) / 2), false);
      continue;
    }
    let best: { row: number; col: number; down: boolean; score: number } | null = null;
    for (let row = 0; row < size; row++)
      for (let col = 0; col < size; col++)
        for (const down of [true, false]) {
          const n = fit(w, row, col, down);
          if (n < 1) continue;
          const score = n + Math.random() * 0.5;
          if (!best || score > best.score) best = { row, col, down, score };
        }
    if (best) place(item, w, best.row, best.col, best.down);
  }

  // Trim empty edges, then number the starting squares in reading order.
  const keys = [...cells.keys()].map((k) => k.split(',').map(Number));
  const top = Math.min(...keys.map((k) => k[0]));
  const left = Math.min(...keys.map((k) => k[1]));
  placed.forEach((p) => {
    p.row -= top;
    p.col -= left;
  });
  placed.sort((a, b) => a.row - b.row || a.col - b.col);
  let n = 0;
  placed.forEach((p, i) => {
    const prev = placed[i - 1];
    p.number = prev && prev.row === p.row && prev.col === p.col ? prev.number : ++n;
  });
  const moved = new Map(keys.map(([r, c]) => [`${r - top},${c - left}`, cells.get(`${r},${c}`)!]));
  return { rows: Math.max(...keys.map((k) => k[0])) - top + 1, cols: Math.max(...keys.map((k) => k[1])) - left + 1, placed, cells: moved };
}

/** The best of several random layouts, or null if too few words will cross. */
export function buildCrossword(words: Item[], size = CROSSWORD_SIZE, target = CROSSWORD_WORDS): Crossword | null {
  const seen = new Set<string>();
  const usable = words.filter((i) => {
    const w = plainWord(i.word);
    if (!canCross(i.word) || seen.has(w)) return false;
    seen.add(w);
    return true;
  });
  if (usable.length < 4) return null;
  let best: Crossword | null = null;
  for (let i = 0; i < 25 && (best?.placed.length ?? 0) < target; i++) {
    const c = tryCrossword(shuffle(usable).sort((a, b) => b.word.length - a.word.length + (Math.random() - 0.5) * 4), size, target);
    if (!best || c.placed.length > best.placed.length) best = c;
  }
  return best && best.placed.length >= 4 ? best : null;
}

/* ---------- Garden ---------- */

/** Plant size from 1 (sprout) to 5 (in full bloom), from how far a word has climbed the review ladder. */
export const plantStage = (step: number) => Math.min(5, 1 + Math.floor((step + 1) / 2));
/** A steady look for each word, so its plant doesn't change between visits. */
export function plantKind(id: string, kinds: number) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % kinds;
}
