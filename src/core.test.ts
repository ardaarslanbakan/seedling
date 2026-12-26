import { describe, expect, it } from 'vitest';
import { acceptable, checkAnswer, specialChars } from './answer';
import { INTERVALS, LEARN_TARGET, blankProgress, plant, review } from './srs';
import { Session } from './session';
import { newCourse, type Item } from './db';
import { cleanField } from './import/anki';
import { guessMapping, levelName, stripCjk, looksLikeHeader, memriseToProgress, parseMemriseProgress } from './import/table';
import { parseDelimited } from './import/csv';

const course = newCourse({ name: 'Test', wordLang: '' });
const mk = (word: string, definition: string, i: number, levelId = 'L1'): Item => ({ id: `i${i}`, courseId: course.id, levelId, order: i, word, definition });
const items = [mk('hola', 'hello', 1), mk('gracias', 'thank you', 2), mk('el perro', 'the dog', 3), mk('adiós', 'goodbye', 4), mk('por favor', 'please', 5), mk('sí', 'yes', 6)];

describe('answer checking', () => {
  it('accepts case, punctuation and spacing differences', () => {
    expect(checkAnswer('  Hola! ', 'hola')).toBe('correct');
    expect(checkAnswer('¿qué tal?', 'qué tal')).toBe('correct');
  });
  it('flags missing accents unless strict', () => {
    expect(checkAnswer('adios', 'adiós')).toBe('accent');
    expect(checkAnswer('adios', 'adiós', [], true)).toBe('wrong');
  });
  it('allows a small typo in longer words', () => {
    expect(checkAnswer('gracais', 'gracias')).toBe('typo');
    expect(checkAnswer('si', 'no')).toBe('wrong');
    expect(checkAnswer('hol', 'hola')).toBe('wrong');
  });
  it('accepts any listed alternative and parenthesised notes', () => {
    expect(checkAnswer('to walk', 'to go, to walk')).toBe('correct');
    expect(checkAnswer('you', 'you (formal)')).toBe('correct');
    expect(checkAnswer('color', 'colour', ['color'])).toBe('correct');
    expect(acceptable('a / b')).toEqual(expect.arrayContaining(['a', 'b']));
  });
  it('finds special characters but not whole alphabets', () => {
    expect(specialChars(['adiós', 'niño', 'hola'])).toEqual(['ñ', 'ó']);
    expect(specialChars(['абвгдеёжзийклмнопрстуфхцчшщъыьэюя'])).toEqual([]);
  });
});

describe('scheduling', () => {
  it('plants with a 4h first interval and climbs the ladder', () => {
    const now = 1_000_000_000;
    let p = plant(blankProgress(items[0]), now);
    expect(p.planted).toBe(true);
    expect(p.due).toBe(now + INTERVALS[0]);
    p = review(p, true, p.due);
    expect(p.step).toBe(1);
    expect(p.due - p.lastSeen).toBe(INTERVALS[1]);
  });
  it('resets on a mistake and marks difficult after repeated mistakes', () => {
    let p = plant(blankProgress(items[0]), 0);
    p = review(p, true, p.due);
    p = review(p, true, p.due);
    p = review(p, false, p.due);
    expect(p.step).toBe(0);
    expect(p.difficult).toBe(false);
    p = review(p, false, p.due);
    expect(p.difficult).toBe(true);
  });
  it('does not advance when reviewed far too early', () => {
    let p = plant(blankProgress(items[0]), 0);
    p = review(p, true, p.due);
    const before = p.step;
    p = review(p, true, p.lastSeen + 1000);
    expect(p.step).toBe(before);
  });
});

describe('learn session', () => {
  it('presents every word, tests each to the target and then finishes', () => {
    const chosen = items.slice(0, 5);
    const s = new Session('learn', course, chosen, items);
    const presented = new Set<string>();
    let guard = 0;
    for (let q = s.next(); q; q = s.next()) {
      if (q.kind === 'present') presented.add(q.item.id);
      else expect(presented.has(q.item.id)).toBe(true);
      if (q.options) expect(q.options).toContain(q.answer);
      if (q.tiles) expect(q.tiles.join(' ')).toEqual(expect.stringContaining(q.answer.split(' ')[0]));
      s.answer(q, true);
      if (++guard > 200) throw new Error('session never ended');
    }
    expect(presented.size).toBe(5);
    expect(guard).toBe(5 * LEARN_TARGET);
    expect([...s.results.values()].every((r) => r.done)).toBe(true);
  });
  it('re-asks a word after a mistake in review', () => {
    const s = new Session('review', course, items.slice(0, 3), items);
    const first = s.next()!;
    s.answer(first, false);
    const seen: string[] = [];
    for (let q = s.next(); q; q = s.next()) {
      seen.push(q.item.id);
      s.answer(q, true);
    }
    expect(seen.filter((id) => id === first.item.id)).toHaveLength(1);
    expect(s.results.get(first.item.id)!.firstTry).toBe(false);
  });
  it('speed review ends when lives run out', () => {
    const s = new Session('speed', course, items, items, { lives: 3 });
    for (let i = 0; i < 3; i++) s.answer(s.next()!, false);
    expect(s.finished).toBe(true);
  });
});

describe('import helpers', () => {
  it('cleans Anki fields', () => {
    const c = cleanField('<div>el&nbsp;<b>perro</b></div>[sound:perro.mp3]<img src="dog.jpg">');
    expect(c.text).toBe('el perro');
    expect(c.sounds).toEqual(['perro.mp3']);
    expect(c.images).toEqual(['dog.jpg']);
    expect(cleanField('{{c1::Madrid::city}} is the capital').text).toBe('Madrid is the capital');
    const alt = cleanField('tyttö\n<div class="alt" hidden>tytto</div>');
    expect(alt.text).toBe('tyttö');
    expect(alt.alts).toEqual(['tytto']);
  });
  it('parses CSV/TSV and guesses columns', () => {
    const t = parseDelimited('Level\tSpanish\tEnglish\n1\thola\thello\n1\tgracias\tthank you', 'x');
    expect(t.columns).toEqual(['Level', 'Spanish', 'English']);
    expect(t.rows).toHaveLength(2);
    const m = guessMapping(t.columns);
    expect(m.level).toBe(0);
    expect(m.definition).toBe(2);
    expect(m.word).toBe(1);
    expect(looksLikeHeader(['hola', 'hello'])).toBe(false);
  });
  it('reads Memrise course download CSVs (Anki text headers, sound tags, progress)', () => {
    const progress = JSON.stringify({ next_date: '2020-01-13T12:00:00Z', last_date: '2020-01-01T12:00:00Z', interval: 12, correct: 11, attempts: 12, is_difficult: true, ignored: false });
    const meta = JSON.stringify({ learnable: 'Finnish', definition: 'English' });
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const text = [
      '﻿#separator:comma',
      '#html:true',
      '#tags column:6',
      '#columns:Learnable,Definition,Audio,Part of Speech,Pronunciation,Level tags,Progress,Learnable meta',
      ['"opettaja"', '"teacher"', '"[sound:a.mp3][sound:b.mp3]"', 'noun', '', '"My_Course::004_Chapter_Four"', q(progress), q(meta)].join(','),
      ['"talo"', '"house &amp; home"', '""', '', '', '"My_Course::004_Chapter_Four"', q('"new"'), q(meta)].join(','),
    ].join('\n');
    const t = parseDelimited(text, 'x');
    expect(t.columns[0]).toBe('Learnable');
    expect(t.rows).toHaveLength(2);
    expect(t.rows[1][1]).toBe('house & home');
    expect(t.audio?.[0]).toBe('a.mp3');
    expect(t.labels).toEqual({ word: 'Finnish', definition: 'English' });
    const m = guessMapping(t.columns, t.rows);
    expect([m.word, m.definition, m.audio, m.level, m.progress]).toEqual([0, 1, 2, 5, 6]);
    expect(m.extras).toEqual([3]);
    expect(levelName(t.rows[0][5])).toEqual({ name: 'Chapter Four', order: 4 });
    const p = memriseToProgress(items[0], parseMemriseProgress(t.rows[0][6])!);
    expect(p.planted).toBe(true);
    expect(p.difficult).toBe(true);
    expect(p.wrong).toBe(1);
    expect(INTERVALS[p.step]).toBe(12 * 24 * 3600_000);
    expect(parseMemriseProgress(t.rows[1][6])).toBeNull();
  });
  it('spots the huge Anki "cards in plain text" dump', () => {
    expect(() => parseDelimited('#separator:tab\n#html:true\n"<div class=""card-content front"">x</div>"\t"y"', 'x')).toThrow(/apkg/);
  });
});

describe('Anki media index', () => {
  it('reads entries that carry size and checksum fields', async () => {
    const { parseMediaEntries } = await import('./import/anki');
    const entry = (name: string) => {
      const n = new TextEncoder().encode(name);
      const body = [0x0a, n.length, ...n, 0x10, 0x89, 0x79, 0x1a, 20, ...new Array(20).fill(7)];
      return [0x0a, body.length, ...body];
    };
    expect(parseMediaEntries(new Uint8Array([...entry('a.mp3'), ...entry('bb.mp3')]))).toEqual(['a.mp3', 'bb.mp3']);
    expect(() => parseMediaEntries(new Uint8Array([0x0a, 0x50, 0x0a]))).toThrow();
  });
});

describe('stripCjk', () => {
  it('removes Chinese glosses but keeps all-Chinese meanings', () => {
    expect(stripCjk('polite, friendly 礼貌的 客气的')).toBe('polite, friendly');
    expect(stripCjk('yet 还 仍 已经 越发')).toBe('yet');
    expect(stripCjk('to tell 告诉，诉说')).toBe('to tell');
    expect(stripCjk('(男) brother')).toBe('brother');
    expect(stripCjk('老师')).toBe('老师');
    expect(stripCjk('teacher')).toBe('teacher');
    expect(stripCjk('to change / to move')).toBe('to change / to move');
    expect(stripCjk('about, around,')).toBe('about, around,');
    expect(stripCjk('to go / 去')).toBe('to go');
  });
});
