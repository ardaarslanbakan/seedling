import { describe, expect, it } from 'vitest';
import type { Item, Progress } from './db';
import {
  buildCrossword, builderQuestion, cellsOf, findCompounds, gameMistake, lengthQuestion, lengthQuestions, lengthVariants, nextBoard, pickWords, plantStage, scramble, truthQuestion,
} from './games';
import { blankProgress, plant } from './srs';

const mk = (word: string, definition: string, i = 0): Item => ({ id: `${word}${i}`, courseId: 'c', levelId: 'l', order: i, word, definition });

describe('lengthVariants', () => {
  it('changes one sound at a time', () => {
    expect(lengthVariants('tuli').sort()).toEqual(['tulii', 'tulli', 'tuuli']);
    expect(lengthVariants('tuuli')).toContain('tuli');
    expect(lengthVariants('kukka')).toContain('kuka');
  });
  it('leaves diphthongs, clusters and phrases alone', () => {
    expect(lengthVariants('tie')).toEqual([]);
    expect(lengthVariants('lapsi')).not.toContain('lappsi');
    expect(lengthVariants('hyvää yötä')).toEqual([]);
  });
});

describe('Long or short questions', () => {
  it('prefers real words as wrong answers and always includes the right one', () => {
    for (let i = 0; i < 30; i++) {
      const q = lengthQuestion(mk('tuli', 'fire'), new Set(['tuli', 'tuuli', 'tulli']))!;
      expect([...q.options].sort()).toEqual(['tuli', 'tulli', 'tuuli']);
    }
  });
  it('never asks the same word twice', () => {
    expect(lengthQuestions([mk('tuli', 'fire', 1), mk('tuli', 'fire', 2)], [])).toHaveLength(1);
  });
});

describe('Pair up boards', () => {
  it('never puts two possible partners on one board', () => {
    const { board, queue } = nextBoard([mk('laiva', 'ship'), mk('vene', 'boat, ship'), mk('laiva', 'vessel', 2), mk('talo', 'house')], 5);
    expect(board.map((b) => b.id)).toEqual(['laiva0', 'talo0']);
    expect(queue).toHaveLength(4);
  });
});

describe('choosing words', () => {
  const items = Array.from({ length: 40 }, (_, i) => mk(`w${i}`, `m${i}`, i));
  const progress = new Map<string, Progress>();
  items.forEach((it, i) => {
    if (i < 30) progress.set(it.id, { ...plant(blankProgress(it), 1000), due: i < 3 ? 0 : 1e15, difficult: i === 5, ignored: i === 6 });
  });
  it('uses only learned words, always including difficult and due ones when there is room', () => {
    for (let r = 0; r < 20; r++) {
      const picked = pickWords(items, progress, 10, 5000);
      expect(new Set(picked.map((p) => p.id)).size).toBe(10);
      expect(picked.every((p) => progress.get(p.id)?.planted && !progress.get(p.id)?.ignored)).toBe(true);
      for (const i of [0, 1, 2, 5]) expect(picked).toContain(items[i]);
    }
  });
  it('a mistake can mark a word difficult but never moves its review', () => {
    const p = plant(blankProgress(items[0]), 1000);
    const twice = gameMistake(gameMistake(p));
    expect(twice.difficult).toBe(true);
    expect([twice.step, twice.due, twice.lastSeen]).toEqual([p.step, p.due, p.lastSeen]);
  });
});

describe('True or false', () => {
  it('a "false" card is never accidentally true', () => {
    const pool = [mk('laiva', 'ship, vessel'), mk('vene', 'boat'), mk('alus', 'vessel'), mk('laiva', 'boat', 2)];
    for (let i = 0; i < 50; i++) {
      const q = truthQuestion(pool[0], [...pool, mk('talo', 'house')], false);
      expect([q.shown, q.truth]).toEqual(['house', false]);
    }
    expect(truthQuestion(pool[0], pool, false).truth).toBe(true); // nothing else fits, so it shows the real one
  });
});

describe('Listen and spell', () => {
  it('scrambles without losing letters or giving the answer away', () => {
    for (let i = 0; i < 50; i++) {
      const s = scramble('yö' + 'tä');
      expect([...s].sort()).toEqual([...'yötä'].sort());
      expect(s.join('')).not.toBe('yötä');
    }
  });
});

describe('Word builder', () => {
  const list = [mk('jääkaappi', 'fridge'), mk('jää', 'ice'), mk('kaappi', 'cupboard'), mk('vaate', 'garment'), mk('vaatekaappi', 'wardrobe'), mk('koko', 'size'), mk('nainen', 'woman'), mk('kokonainen', 'whole'), mk('talo', 'house')];
  it('finds real compounds and skips look-alikes', () => {
    expect(findCompounds(list).map((c) => c.item.word).sort()).toEqual(['jääkaappi', 'vaatekaappi']);
  });
  it('never offers a tile that would build another real word with either half', () => {
    const real = new Set(list.map((i) => i.word));
    const c = findCompounds(list).find((x) => x.item.word === 'jääkaappi')!;
    for (let i = 0; i < 30; i++) {
      const q = builderQuestion(c, list, real);
      const tiles = q.tiles.map((t) => t.word);
      expect(tiles).toEqual(expect.arrayContaining(['jää', 'kaappi']));
      expect(tiles).not.toContain('vaate');
    }
  });
});

describe('Crossword', () => {
  const words = 'talo kissa koira omena metsä järvi kukka leipä maito aurinko ikkuna kirjasto juusto tuuli sade talvi'.split(' ').map((w, i) => mk(w, 'm' + i));
  it('only has words that agree where they cross, all joined together', () => {
    for (let r = 0; r < 40; r++) {
      const c = buildCrossword(words)!;
      expect(c.placed.length).toBeGreaterThanOrEqual(5);
      const uses = new Map<string, number>();
      for (const p of c.placed) cellsOf(p).forEach((k, i) => { expect(c.cells.get(k)).toBe(p.word[i]); uses.set(k, (uses.get(k) ?? 0) + 1); });
      expect(uses.size).toBe(c.cells.size);
      // Every word must be reachable from the first through crossings.
      const seen = new Set([0]);
      for (let grew = true; grew; ) { grew = false; c.placed.forEach((p, i) => { if (!seen.has(i) && [...seen].some((j) => cellsOf(c.placed[j]).some((k) => cellsOf(p).includes(k)))) { seen.add(i); grew = true; } }); }
      expect(seen.size).toBe(c.placed.length);
      // Every run of 2+ letters in the grid must be one of the words.
      const runs: string[] = [];
      for (const down of [false, true]) for (let a = 0; a < (down ? c.cols : c.rows); a++) { let run = ''; for (let b = 0; b <= (down ? c.rows : c.cols); b++) { const l = c.cells.get(down ? `${b},${a}` : `${a},${b}`); if (l) run += l; else { if (run.length > 1) runs.push(run); run = ''; } } }
      expect(runs.sort()).toEqual(c.placed.map((p) => p.word).sort());
      expect(Math.max(c.rows, c.cols)).toBeLessThanOrEqual(10);
    }
  });
  it('gives up politely when there are too few words', () => expect(buildCrossword(words.slice(0, 3))).toBeNull());
});

it('plants grow through every stage as reviews succeed', () => {
  expect([0, 1, 3, 5, 7, 9].map(plantStage)).toEqual([1, 2, 3, 4, 5, 5]);
});
