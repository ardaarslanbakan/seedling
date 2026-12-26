import type { Course, Item } from './db';
import { LEARN_TARGET } from './srs';
import { normalize } from './answer';

export type Mode = 'learn' | 'review' | 'difficult' | 'speed';
export type Kind = 'present' | 'mc' | 'mcReverse' | 'typing' | 'typingReverse' | 'tapping' | 'audio';

export interface Question {
  seq: number;
  kind: Kind;
  item: Item;
  /** Which side of the item is shown as the prompt. */
  promptSide: 'word' | 'definition';
  prompt: string;
  answer: string;
  alts: string[];
  options?: string[];
  tiles?: string[];
}

export interface ItemResult {
  item: Item;
  /** Right on the first attempt in this session (review modes). */
  firstTry: boolean;
  mistakes: number;
  done: boolean;
}

export function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);

export interface SessionOptions {
  /** Whether an item can be played as sound (own audio or TTS). */
  canPlay?: (item: Item) => boolean;
  lives?: number;
}

export class Session {
  readonly mode: Mode;
  readonly course: Course;
  readonly items: Item[];
  private pool: Item[];
  private canPlay: (item: Item) => boolean;
  private seq = 0;
  private lastItemId: string | null = null;
  private lastKind: Kind | null = null;
  /** learn: correct-answer count per item; 0 = not yet presented. */
  private growth = new Map<string, number>();
  /** review modes: items still to ask, in order. */
  private queue: Item[] = [];
  readonly results = new Map<string, ItemResult>();
  lives: number;
  score = 0;
  combo = 0;

  constructor(mode: Mode, course: Course, items: Item[], pool: Item[], opts: SessionOptions = {}) {
    this.mode = mode;
    this.course = course;
    this.items = items;
    this.pool = pool.length ? pool : items;
    this.canPlay = opts.canPlay ?? (() => false);
    this.lives = opts.lives ?? 3;
    for (const it of items) {
      this.results.set(it.id, { item: it, firstTry: true, mistakes: 0, done: false });
      this.growth.set(it.id, 0);
    }
    this.queue = mode === 'learn' ? [] : items.slice();
  }

  get total() {
    return this.items.length;
  }

  /** 0..1 */
  get progress(): number {
    if (!this.items.length) return 1;
    if (this.mode === 'learn') {
      let sum = 0;
      for (const g of this.growth.values()) sum += Math.min(g, LEARN_TARGET);
      return sum / (this.items.length * LEARN_TARGET);
    }
    let done = 0;
    for (const r of this.results.values()) if (r.done) done++;
    return done / this.items.length;
  }

  get finished(): boolean {
    if (this.mode === 'speed' && this.lives <= 0) return true;
    if (this.mode === 'learn') return [...this.growth.values()].every((g) => g >= LEARN_TARGET);
    return this.queue.length === 0;
  }

  next(): Question | null {
    if (this.finished) return null;
    return this.mode === 'learn' ? this.nextLearn() : this.nextReview();
  }

  private nextLearn(): Question | null {
    const intro = this.items.filter((i) => (this.growth.get(i.id) ?? 0) > 0);
    const active = intro.filter((i) => (this.growth.get(i.id) ?? 0) < LEARN_TARGET);
    const pending = this.items.filter((i) => (this.growth.get(i.id) ?? 0) === 0);
    const weak = active.filter((i) => (this.growth.get(i.id) ?? 0) <= 2);

    if (pending.length && this.lastKind !== 'present' && (weak.length < 2 || !active.length)) {
      return this.make('present', pending[0]);
    }
    if (!active.length) return pending.length ? this.make('present', pending[0]) : null;

    let choices = active.filter((i) => i.id !== this.lastItemId);
    if (!choices.length) choices = active;
    const min = Math.min(...choices.map((i) => this.growth.get(i.id) ?? 0));
    const lowest = shuffle(choices.filter((i) => (this.growth.get(i.id) ?? 0) === min));
    const item = lowest[0];
    return this.make(this.learnKind(item, min), item);
  }

  private learnKind(item: Item, growth: number): Kind {
    const mode = this.course.typingMode;
    const typeKind: Kind = mode === 'definition' ? 'typingReverse' : 'typing';
    const otherType: Kind = mode === 'both' ? 'typingReverse' : typeKind;
    if (growth <= 1) return this.canMc() ? 'mc' : typeKind;
    if (growth === 2) {
      if (this.canPlay(item) && this.canMc() && Math.random() < 0.4) return 'audio';
      return this.canMc() ? 'mcReverse' : typeKind;
    }
    if (growth === 3) {
      const tapSide = mode === 'definition' ? item.definition : item.word;
      if (words(tapSide).length >= 2) return 'tapping';
      return otherType;
    }
    return typeKind;
  }

  private nextReview(): Question | null {
    const item = this.queue[0];
    if (!item) return null;
    const res = this.results.get(item.id)!;
    let kind: Kind;
    if (this.mode === 'speed') {
      kind = Math.random() < 0.5 ? 'mc' : 'mcReverse';
    } else if (!res.firstTry) {
      // Second chance after a mistake: an easier test.
      kind = this.canMc() ? 'mcReverse' : 'typing';
    } else {
      const mode = this.course.typingMode;
      const r = Math.random();
      const typeKind: Kind = mode === 'definition' ? 'typingReverse' : mode === 'both' && r < 0.25 ? 'typingReverse' : 'typing';
      const tapSide = mode === 'definition' ? item.definition : item.word;
      if (!this.canMc() || r < 0.5) kind = typeKind;
      else if (r < 0.62 && words(tapSide).length >= 2) kind = 'tapping';
      else if (r < 0.72 && this.canPlay(item)) kind = 'audio';
      else kind = r < 0.86 ? 'mcReverse' : 'mc';
    }
    return this.make(kind, item);
  }

  private canMc() {
    return this.pool.length >= 3 || this.items.length >= 3;
  }

  private make(kind: Kind, item: Item): Question {
    this.lastItemId = item.id;
    this.lastKind = kind;
    const base = { seq: ++this.seq, kind, item };
    switch (kind) {
      case 'present':
        return { ...base, promptSide: 'word', prompt: item.word, answer: item.definition, alts: [] };
      case 'mc':
        return {
          ...base,
          promptSide: 'word',
          prompt: item.word,
          answer: item.definition,
          alts: item.defAlts ?? [],
          options: this.options(item, 'definition', 4),
        };
      case 'mcReverse':
      case 'audio':
        return {
          ...base,
          promptSide: 'definition',
          prompt: item.definition,
          answer: item.word,
          alts: item.alts ?? [],
          options: this.options(item, 'word', kind === 'audio' ? 4 : 6),
        };
      case 'typing':
        return { ...base, promptSide: 'definition', prompt: item.definition, answer: item.word, alts: item.alts ?? [] };
      case 'typingReverse':
        return { ...base, promptSide: 'word', prompt: item.word, answer: item.definition, alts: item.defAlts ?? [] };
      case 'tapping': {
        const reverse = this.course.typingMode === 'definition';
        const answer = reverse ? item.definition : item.word;
        return {
          ...base,
          promptSide: reverse ? 'word' : 'definition',
          prompt: reverse ? item.word : item.definition,
          answer,
          alts: [],
          tiles: this.tiles(item, answer, reverse ? 'definition' : 'word'),
        };
      }
    }
  }

  private options(item: Item, side: 'word' | 'definition', n: number): string[] {
    const right = item[side];
    const seen = new Set([normalize(right)]);
    const sameLevel = shuffle(this.pool.filter((i) => i.levelId === item.levelId && i.id !== item.id));
    const rest = shuffle(this.pool.filter((i) => i.levelId !== item.levelId && i.id !== item.id));
    const picks: string[] = [];
    for (const cand of [...sameLevel, ...rest]) {
      if (picks.length >= n - 1) break;
      const v = cand[side];
      const k = normalize(v);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      picks.push(v);
    }
    return shuffle([right, ...picks]);
  }

  private tiles(item: Item, answer: string, side: 'word' | 'definition'): string[] {
    const own = words(answer);
    const ownSet = new Set(own.map((w) => normalize(w)));
    const extra: string[] = [];
    for (const cand of shuffle(this.pool.filter((i) => i.id !== item.id))) {
      for (const w of words(cand[side])) {
        const k = normalize(w);
        if (!k || ownSet.has(k)) continue;
        ownSet.add(k);
        extra.push(w);
        if (extra.length >= Math.max(3, Math.min(6, own.length))) break;
      }
      if (extra.length >= Math.max(3, Math.min(6, own.length))) break;
    }
    return shuffle([...own, ...extra]);
  }

  /** Record the outcome of the current question. Returns points earned. */
  answer(q: Question, correct: boolean): number {
    const res = this.results.get(q.item.id)!;
    let points = 0;
    if (this.mode === 'learn') {
      const g = this.growth.get(q.item.id) ?? 0;
      if (correct) {
        this.growth.set(q.item.id, g + 1);
        if (g + 1 >= LEARN_TARGET) res.done = true;
      } else {
        this.growth.set(q.item.id, Math.max(1, g - 1));
        res.mistakes++;
        res.firstTry = false;
      }
    } else {
      this.queue.shift();
      if (correct) {
        res.done = true;
      } else {
        res.mistakes++;
        res.firstTry = false;
        if (this.mode === 'speed') {
          this.lives--;
          res.done = true;
        } else {
          // Ask again a few questions later.
          const at = Math.min(this.queue.length, 3);
          this.queue.splice(at, 0, q.item);
        }
      }
    }
    if (q.kind === 'present') return 0;
    if (correct) {
      this.combo++;
      const base = q.kind === 'typing' || q.kind === 'typingReverse' || q.kind === 'tapping' ? 15 : 10;
      points = base + Math.min(this.combo, 10);
    } else {
      this.combo = 0;
    }
    this.score += points;
    return points;
  }
}
