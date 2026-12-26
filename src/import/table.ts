import { db, newCourse, uid, type Course, type Item, type Level, type Progress } from '../db';
import { INTERVALS } from '../srs';
import { normalize } from '../answer';

/** Common shape every importer produces before the user maps columns. */
export interface ImportTable {
  source: 'csv' | 'anki';
  name: string;
  columns: string[];
  rows: string[][];
  /** Per-row group, e.g. the Anki subdeck or level tag. Used as levels when present. */
  groups?: string[];
  groupSource?: 'deck' | 'tag';
  audio?: (string | undefined)[];
  images?: (string | undefined)[];
  /** Hidden alternative answers found inside cells, per row: column index -> alternatives. */
  cellAlts?: Record<number, string[]>[];
  /** Language names for the two sides, when the file says (Memrise exports do). */
  labels?: { word?: string; definition?: string };
  loadMedia?: (names: Set<string>) => Promise<Map<string, Blob>>;
}

export interface Mapping {
  word: number;
  definition: number;
  alts?: number;
  defAlts?: number;
  /** Columns shown together as extra info (part of speech, pronunciation...). */
  extras?: number[];
  mem?: number;
  level?: number;
  audio?: number;
  /** Memrise progress JSON column. */
  progress?: number;
}

export interface BuildOptions {
  name: string;
  wordLabel: string;
  defLabel: string;
  wordLang: string;
  /** How to split into levels when there's no level column / groups. */
  levelSize: number;
  useGroups: boolean;
  importProgress?: boolean;
  /** Skip a word + meaning that already appeared earlier in the file. */
  skipRepeats?: boolean;
  /** Remove Chinese/Japanese/Korean glosses from meanings. */
  stripCjk?: boolean;
  /** Add to an existing course instead of creating one. */
  intoCourseId?: string;
}

export interface BuildResult {
  course: Course;
  added: number;
  matched: number;
  duplicates: number;
  progress: number;
}

/** Key for matching the same word across files: ignores case, punctuation, accents-as-typed and Chinese glosses. */
const HAN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu;
export const meaningKey = (s: string) => normalize(s.replace(HAN, ' '));
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff01-\uff60]+/gu;
/** "polite, friendly 礼貌的 客气的" -> "polite, friendly". Text that is only CJK is left alone. */
export function stripCjk(s: string): string {
  CJK.lastIndex = 0;
  if (!CJK.test(s)) return s;
  CJK.lastIndex = 0;
  const t = s
    .replace(CJK, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+([,;)])/g, '$1')
    .replace(/^[\s,;/]+|[\s,;/(]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t || s;
}
export const hasCjk = (s: string) => stripCjk(s) !== s.trim();
const pairKey = (word: string, definition: string) => `${normalize(word)}|${meaningKey(definition) || normalize(definition)}`;

const cell = (row: string[], i: number | undefined) => (i === undefined || i < 0 ? '' : (row[i] ?? '').trim());
const nonEmpty = <T,>(a: T[]) => (a.length ? a : undefined);
const splitAlts = (s: string) =>
  s
    .split(/[|;]/)
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * "My_Course::004_Chapter_Four" -> { name: "Chapter Four", order: 4 }
 */
export function levelName(raw: string): { name: string; order?: number } {
  const last = raw.split('::').pop() ?? raw;
  let name = last.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  let order: number | undefined;
  const m = name.match(/^(\d+)[\s.)-]+(.+)$/);
  if (m) {
    order = Number(m[1]);
    name = m[2].trim();
  } else if (/^\d+$/.test(name)) {
    order = Number(name);
    name = `Level ${name}`;
  }
  return { name: name || raw, order };
}

interface MemriseProgress {
  ignored?: boolean;
  last_date?: string;
  next_date?: string;
  interval?: number;
  correct?: number;
  attempts?: number;
  is_difficult?: boolean;
}

export function parseMemriseProgress(s: string): MemriseProgress | null {
  if (!s || s[0] !== '{') return null;
  try {
    const p = JSON.parse(s) as MemriseProgress;
    return p && (p.next_date || p.interval !== undefined || p.ignored) ? p : null;
  } catch {
    return null;
  }
}

/** Closest step on our interval ladder to a Memrise interval in days. */
function stepFor(days: number) {
  const ms = Math.max(days, 0.01) * 24 * 3600_000;
  let best = 0;
  for (let i = 1; i < INTERVALS.length; i++) if (Math.abs(Math.log(INTERVALS[i] / ms)) < Math.abs(Math.log(INTERVALS[best] / ms))) best = i;
  return best;
}

export function memriseToProgress(item: Item, p: MemriseProgress, now = Date.now()): Progress {
  const learned = !!p.next_date;
  const correct = p.correct ?? 0;
  const difficult = !!p.is_difficult;
  return {
    itemId: item.id,
    courseId: item.courseId,
    levelId: item.levelId,
    planted: learned,
    step: learned ? stepFor(p.interval ?? 0) : 0,
    due: learned ? Date.parse(p.next_date!) || now : 0,
    lastSeen: Date.parse(p.last_date ?? '') || 0,
    correct,
    wrong: Math.max(0, (p.attempts ?? correct) - correct),
    recentWrong: difficult ? 2 : 0,
    difficult: learned && difficult,
    ignored: !!p.ignored,
  };
}

export function countCjk(table: ImportTable, map: Mapping): number {
  let n = 0;
  for (const r of table.rows) if (hasCjk(cell(r, map.definition))) n++;
  return n;
}

export function countRepeats(table: ImportTable, map: Mapping): number {
  const seen = new Set<string>();
  let n = 0;
  for (const r of table.rows) {
    const w = cell(r, map.word);
    const d = cell(r, map.definition);
    if (!w || !d) continue;
    const k = pairKey(w, d);
    if (seen.has(k)) n++;
    else seen.add(k);
  }
  return n;
}

export function countProgress(table: ImportTable, col: number | undefined): number {
  if (col === undefined) return 0;
  let n = 0;
  for (const r of table.rows) if (parseMemriseProgress(r[col] ?? '')?.next_date) n++;
  return n;
}

export async function buildCourse(table: ImportTable, map: Mapping, opts: BuildOptions): Promise<BuildResult> {
  let course: Course;
  let levels: Level[] = [];
  let existing: Item[] = [];
  let order = 0;
  if (opts.intoCourseId) {
    const found = await db.courses.get(opts.intoCourseId);
    if (!found) throw new Error('Course not found');
    course = found;
    levels = await db.levels.where('courseId').equals(course.id).sortBy('order');
    existing = await db.items.where('courseId').equals(course.id).toArray();
    order = existing.reduce((m, i) => Math.max(m, i.order + 1), 0);
  } else {
    course = newCourse({ name: opts.name, wordLabel: opts.wordLabel, defLabel: opts.defLabel, wordLang: opts.wordLang });
  }

  // Match rows to words already in the course: same word and meaning (all copies, since a course can
  // repeat a word in several levels), or failing that a word that appears only once.
  const byPair = new Map<string, Item[]>();
  const byWord = new Map<string, Item | null>();
  for (const it of existing) {
    const k = pairKey(it.word, it.definition);
    byPair.set(k, [...(byPair.get(k) ?? []), it]);
    const w = normalize(it.word);
    byWord.set(w, byWord.has(w) ? null : it);
  }
  const seenInFile = new Set<string>();
  const updated = new Map<string, Item>();
  let duplicates = 0;
  const existingProgress = new Map((await db.progress.where('courseId').equals(course.id).toArray()).map((p) => [p.itemId, p]));

  const levelByName = new Map(levels.map((l) => [l.name, l]));
  const newLevels: (Level & { sortKey: number; seen: number })[] = [];
  const getLevel = (raw: string) => {
    const { name, order: sortKey } = levelName(raw);
    let l = levelByName.get(name);
    if (!l) {
      const nl = { id: uid(), courseId: course.id, name, order: 0, sortKey: sortKey ?? Infinity, seen: newLevels.length };
      newLevels.push(nl);
      levelByName.set(name, nl);
      l = nl;
    }
    return l;
  };

  const items: Item[] = [];
  const progress: Progress[] = [];
  const mediaNames = new Set<string>();
  let matched = 0;
  let chunkIndex = 0;
  let inChunk = 0;
  const startLevelNo = levels.length;

  table.rows.forEach((row, r) => {
    const word = cell(row, map.word);
    const definition = opts.stripCjk ? stripCjk(cell(row, map.definition)) : cell(row, map.definition);
    if (!word || !definition) return;

    const mp = opts.importProgress ? parseMemriseProgress(cell(row, map.progress)) : null;

    const key = pairKey(word, definition);
    const single = byWord.get(normalize(word));
    const matches = byPair.get(key) ?? (single ? [single] : []);
    const inCell = table.cellAlts?.[r] ?? {};
    const rowAudio = cell(row, map.audio).replace(/^\[sound:(.*)\]$/, '$1') || table.audio?.[r];
    const rowExtra = (map.extras ?? [])
      .map((i) => cell(row, i))
      .filter(Boolean)
      .join(' · ');
    if (matches.length) {
      matched++;
      for (const m of matches) {
        if (mp && !existingProgress.get(m.id)?.planted) progress.push(memriseToProgress(m, mp));
        // Fill in what the other file knows: extra accepted spellings, missing audio.
        const target = updated.get(m.id) ?? m;
        const alts = [...new Set([...(target.alts ?? []), ...(inCell[map.word] ?? [])])];
        const needsAudio = !target.audio && rowAudio;
        const extra = target.extra || rowExtra;
        if (alts.length !== (target.alts?.length ?? 0) || needsAudio || extra !== target.extra) {
          const u = { ...target, alts: alts.length ? alts : undefined, audio: target.audio || rowAudio || undefined, extra: extra || undefined };
          if (needsAudio && !/^(https?:|data:)/.test(rowAudio)) mediaNames.add(rowAudio);
          updated.set(m.id, u);
        }
      }
      return;
    }
    // The same word + meaning twice in one file: keep the first (Memrise shared progress between them).
    if (opts.skipRepeats && seenInFile.has(key)) {
      duplicates++;
      return;
    }
    seenInFile.add(key);

    let rawLevel: string;
    const levelCell = cell(row, map.level);
    if (levelCell) rawLevel = levelCell;
    else if (opts.useGroups && table.groups?.[r]) rawLevel = table.groups[r];
    else {
      if (inChunk >= opts.levelSize) {
        chunkIndex++;
        inChunk = 0;
      }
      inChunk++;
      rawLevel = `Level ${startLevelNo + chunkIndex + 1}`;
    }
    const level = getLevel(rawLevel);

    const audio = rowAudio;
    const image = table.images?.[r];
    if (audio && !/^(https?:|data:)/.test(audio)) mediaNames.add(audio);
    if (image && !/^(https?:|data:)/.test(image)) mediaNames.add(image);

    const extra = rowExtra;

    const item: Item = {
      id: uid(),
      courseId: course.id,
      levelId: level.id,
      order: order++,
      word,
      definition,
      alts: nonEmpty([...(map.alts !== undefined ? splitAlts(cell(row, map.alts)) : []), ...(inCell[map.word] ?? [])]),
      defAlts: nonEmpty(
        [...(map.defAlts !== undefined ? splitAlts(cell(row, map.defAlts)) : []), ...(inCell[map.definition] ?? [])].map((a) => (opts.stripCjk ? stripCjk(a) : a)),
      ),
      extra: extra || undefined,
      mem: cell(row, map.mem) || undefined,
      audio: audio || undefined,
      image: image || undefined,
    };
    items.push(item);
    if (mp) progress.push(memriseToProgress(item, mp));
  });

  if (!items.length && !matched && !duplicates) throw new Error('No rows had both a word and a definition.');

  // Number-prefixed levels ("004_...") go in numeric order; the rest keep file order.
  newLevels.sort((a, b) => a.sortKey - b.sortKey || a.seen - b.seen);
  newLevels.forEach((l, i) => (l.order = levels.length + i));
  // Keep item order consistent with level order.
  const levelRank = new Map(newLevels.map((l) => [l.id, l.order]));
  items.sort((a, b) => (levelRank.get(a.levelId) ?? 0) - (levelRank.get(b.levelId) ?? 0) || a.order - b.order);
  items.forEach((it, i) => (it.order = order - items.length + i));

  const media = table.loadMedia && mediaNames.size ? await table.loadMedia(mediaNames) : new Map<string, Blob>();

  course.updatedAt = Date.now();
  await db.transaction('rw', [db.courses, db.levels, db.items, db.progress, db.media], async () => {
    await db.courses.put(course);
    await db.levels.bulkPut(newLevels.map(({ sortKey: _s, seen: _n, ...l }) => l));
    await db.items.bulkPut(items);
    await db.items.bulkPut([...updated.values()]);
    await db.progress.bulkPut(progress);
    await db.media.bulkPut([...media].map(([name, blob]) => ({ key: `${course.id}/${name}`, courseId: course.id, blob })));
  });
  return { course, added: items.length, matched, duplicates, progress: new Set(progress.filter((p) => p.planted).map((p) => p.itemId)).size };
}

const HEADER_WORDS = new Set(
  'word words term terms definition definitions meaning meanings translation front back question answer level levels audio sound image extra notes note mem example english spanish french german italian japanese korean chinese russian portuguese turkish arabic dutch finnish swedish target source native learning learnable'.split(
    ' ',
  ),
);

export function looksLikeHeader(row: string[] | undefined): boolean {
  if (!row) return false;
  return row.some((c) => HEADER_WORDS.has(c.trim().toLowerCase()));
}

/** Best-guess column mapping from header names. */
export function guessMapping(columns: string[], rows: string[][] = []): Mapping {
  const lower = columns.map((c) => c.trim().toLowerCase());
  const find = (re: RegExp, skip: (number | undefined)[] = []) => {
    const i = lower.findIndex((c, idx) => re.test(c) && !skip.includes(idx));
    return i >= 0 ? i : undefined;
  };
  const level = find(/^(level|lesson|chapter|unit|section)/);
  let word = find(/^(learnable|word|words|term|front|question|target|expression|vocab)$|^(word|term|front)\b/, [level]);
  let definition = find(/^(definition|meaning|translation|back|answer|english|native)/, [level, word]);
  const free = (taken: (number | undefined)[]) => columns.findIndex((_, i) => !taken.includes(i));
  if (word === undefined) word = free([level, definition]);
  if (definition === undefined) definition = free([level, word]);
  if (word < 0) word = 0;
  if (definition < 0) definition = word === 0 ? 1 : 0;
  const m: Mapping = { word, definition };
  if (level !== undefined) m.level = level;
  const taken = () => [m.word, m.definition, m.level, m.audio, m.progress, m.mem];
  const audio = find(/^(audio|sound)/, taken());
  if (audio !== undefined) m.audio = audio;
  const progress = find(/^progress$/, taken());
  if (progress !== undefined && rows.some((r) => parseMemriseProgress(r[progress] ?? ''))) m.progress = progress;
  const mem = find(/^(mems?|mnemonic)$/, taken());
  if (mem !== undefined && rows.some((r) => r[mem]?.trim())) m.mem = mem;
  const extras = lower
    .map((c, i) => (/^(extra|notes?|part of speech|pos|example|reading|pronunciation|attributes)/.test(c) && !taken().includes(i) ? i : -1))
    .filter((i) => i >= 0 && rows.some((r) => r[i]?.trim()));
  if (extras.length) m.extras = extras;
  return m;
}
