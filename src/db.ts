import Dexie, { type Table } from 'dexie';

export type TypingMode = 'word' | 'definition' | 'both';

export interface Course {
  id: string;
  name: string;
  description?: string;
  /** Column label for the thing being learned, e.g. "Spanish". */
  wordLabel: string;
  /** Column label for the known side, e.g. "English". */
  defLabel: string;
  /** BCP-47 language tag used for text-to-speech of the word, e.g. "es-ES". Empty = no TTS. */
  wordLang?: string;
  /** Name of the speech voice to use. Empty = best available for wordLang. */
  voice?: string;
  typingMode: TypingMode;
  strictAccents: boolean;
  newPerSession: number;
  reviewPerSession: number;
  createdAt: number;
  updatedAt: number;
}

export interface Level {
  id: string;
  courseId: string;
  name: string;
  order: number;
}

export interface Item {
  id: string;
  courseId: string;
  levelId: string;
  order: number;
  word: string;
  definition: string;
  /** Other accepted spellings of the word. */
  alts?: string[];
  /** Other accepted definitions. */
  defAlts?: string[];
  /** Extra info shown on the card (part of speech, pronunciation, example...). */
  extra?: string;
  /** Media filename (stored in the media table) for audio of the word. */
  audio?: string;
  image?: string;
  /** Your own mnemonic. */
  mem?: string;
}

export interface Progress {
  itemId: string;
  courseId: string;
  levelId: string;
  /** True once the item has been through a learning session. */
  planted: boolean;
  /** Index into the review interval ladder. */
  step: number;
  /** Timestamp the next review is due. */
  due: number;
  lastSeen: number;
  correct: number;
  wrong: number;
  /** Recent mistakes; 2+ marks the item as difficult. */
  recentWrong: number;
  difficult: boolean;
  ignored: boolean;
}

export interface Media {
  key: string; // `${courseId}/${filename}`
  courseId: string;
  blob: Blob;
}

export interface DayStat {
  date: string; // YYYY-MM-DD local
  points: number;
  learned: number;
  reviewed: number;
}

export interface Setting {
  key: string;
  value: unknown;
}

export interface Tombstone {
  id: string; // `${tbl}\u0000${key}`
  tbl: SyncedTable;
  key: string;
  u?: number;
}

export const SYNCED_TABLES = ['courses', 'levels', 'items', 'progress', 'days', 'settings', 'media'] as const;
export type SyncedTable = (typeof SYNCED_TABLES)[number];

class SeedlingDB extends Dexie {
  courses!: Table<Course, string>;
  levels!: Table<Level, string>;
  items!: Table<Item, string>;
  progress!: Table<Progress, string>;
  media!: Table<Media, string>;
  days!: Table<DayStat, string>;
  settings!: Table<Setting, string>;
  tomb!: Table<Tombstone, string>;

  constructor() {
    super('seedling');
    this.version(1).stores({
      courses: 'id, updatedAt',
      levels: 'id, courseId',
      items: 'id, courseId, levelId',
      progress: 'itemId, courseId, levelId, due',
      media: 'key, courseId',
      days: 'date',
      settings: 'key',
    });
    // v2: sync. `_d` = changed here and not yet uploaded, `_u` = when it changed.
    this.version(2)
      .stores({
        courses: 'id, updatedAt, _d',
        levels: 'id, courseId, _d',
        items: 'id, courseId, levelId, _d',
        progress: 'itemId, courseId, levelId, due, _d',
        media: 'key, courseId, _d',
        days: 'date, _d',
        settings: 'key, _d',
        tomb: 'id',
      })
      .upgrade(async (tx) => {
        const now = Date.now();
        for (const t of SYNCED_TABLES) await tx.table(t).toCollection().modify({ _d: 1, _u: now });
      });
  }
}

export const db = new SeedlingDB();

/** Marks a transaction as applying changes that came from the server, so they aren't sent back. */
export const REMOTE = '__seedlingRemote';
const isRemote = (tx: unknown) => !!(tx as Record<string, unknown> | undefined)?.[REMOTE];

let onLocalChange: () => void = () => {};
export function setLocalChangeListener(fn: () => void) {
  onLocalChange = fn;
}

for (const t of SYNCED_TABLES) {
  const table = db.table(t);
  table.hook('creating', function (_key, obj, tx) {
    if (isRemote(tx)) return;
    obj._d = 1;
    obj._u = Date.now();
    this.onsuccess = () => onLocalChange();
  });
  table.hook('updating', function (mods, _key, _obj, tx) {
    if (isRemote(tx)) return;
    this.onsuccess = () => onLocalChange();
    return { _d: 1, _u: Date.now() };
  });
  table.hook('deleting', function (key, _obj, tx) {
    if (isRemote(tx)) return;
    // Record the deletion for sync once it has happened, outside this transaction (which doesn't include `tomb`).
    const tomb = { id: `${t}\u0000${key}`, tbl: t, key: String(key), u: Date.now() };
    this.onsuccess = () => {
      Dexie.ignoreTransaction(() => db.tomb.put(tomb))
        .then(() => onLocalChange())
        .catch(() => {});
    };
  });
}

export const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

export function newCourse(partial: Partial<Course> & { name: string }): Course {
  const now = Date.now();
  return {
    id: uid(),
    wordLabel: 'Word',
    defLabel: 'Meaning',
    wordLang: '',
    typingMode: 'word',
    strictAccents: false,
    newPerSession: 5,
    reviewPerSession: 30,
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

export async function deleteCourse(courseId: string) {
  await db.transaction('rw', [db.courses, db.levels, db.items, db.progress, db.media], async () => {
    await db.courses.delete(courseId);
    await db.levels.where('courseId').equals(courseId).delete();
    await db.items.where('courseId').equals(courseId).delete();
    await db.progress.where('courseId').equals(courseId).delete();
    await db.media.where('courseId').equals(courseId).delete();
  });
}

export async function deleteItems(ids: string[]) {
  await db.transaction('rw', [db.items, db.progress], async () => {
    await db.items.bulkDelete(ids);
    await db.progress.bulkDelete(ids);
  });
}

export function todayKey(d = new Date()) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export async function addDayStats(delta: Partial<Omit<DayStat, 'date'>>) {
  const date = todayKey();
  await db.transaction('rw', db.days, async () => {
    const cur = (await db.days.get(date)) ?? { date, points: 0, learned: 0, reviewed: 0 };
    cur.points += delta.points ?? 0;
    cur.learned += delta.learned ?? 0;
    cur.reviewed += delta.reviewed ?? 0;
    await db.days.put(cur);
  });
}

export function streakFrom(days: DayStat[]): number {
  const active = new Set(days.filter((d) => d.points > 0).map((d) => d.date));
  const d = new Date();
  // Today not done yet doesn't break the streak.
  if (!active.has(todayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (active.has(todayKey(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await db.settings.get(key);
  return (s?.value as T) ?? fallback;
}

export async function setSetting(key: string, value: unknown) {
  await db.settings.put({ key, value });
}

/** Object URLs for media, cached per key. */
const mediaUrls = new Map<string, string>();
export async function mediaUrl(courseId: string, filename?: string): Promise<string | undefined> {
  if (!filename) return undefined;
  const key = `${courseId}/${filename}`;
  const cached = mediaUrls.get(key);
  if (cached) return cached;
  const m = await db.media.get(key);
  if (!m) return undefined;
  const url = URL.createObjectURL(m.blob);
  mediaUrls.set(key, url);
  return url;
}
