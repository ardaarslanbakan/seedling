import Dexie from 'dexie';
import { db, REMOTE, setLocalChangeListener, SYNCED_TABLES, type SyncedTable } from './db';

/**
 * Two-way sync with the Seedling server.
 *
 * Local writes mark records dirty (`_d = 1`, see db.ts). A sync pushes dirty records and
 * deletions, uploads changed audio/images, then pulls everything the server has seen since
 * the last pull. Later writes win. Records still dirty here are never overwritten by a pull;
 * they're pushed on the next round instead.
 *
 * The connection (server + key) is per device, so it lives in localStorage, not the synced DB.
 */

const CONFIG_KEY = 'seedling.sync';
/** Pull a little overlap in case two server clocks disagree; re-applying is harmless. */
const OVERLAP = 5 * 60 * 1000 * 1000;
const PUSH_BATCH = 400;
const KEY_FIELD: Record<SyncedTable, string> = {
  courses: 'id',
  levels: 'id',
  items: 'id',
  progress: 'itemId',
  days: 'date',
  settings: 'key',
  media: 'key',
};

export interface SyncConfig {
  server: string; // '' = same origin
  key: string;
  lastSeq: number;
  lastSync?: number;
}

export type SyncState = { status: 'off' } | { status: 'idle'; lastSync?: number } | { status: 'syncing'; detail?: string } | { status: 'error'; message: string; lastSync?: number };

type Row = Record<string, unknown> & { _d?: number; _u?: number };

let state: SyncState = { status: 'off' };
const listeners = new Set<(s: SyncState) => void>();

function setState(s: SyncState) {
  state = s;
  for (const l of listeners) l(s);
}

export function getSyncState() {
  return state;
}

export function onSyncState(fn: (s: SyncState) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getConfig(): SyncConfig | null {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    return raw ? (JSON.parse(raw) as SyncConfig) : null;
  } catch {
    return null;
  }
}

function saveConfig(c: SyncConfig | null) {
  try {
    if (c) localStorage.setItem(CONFIG_KEY, JSON.stringify(c));
    else localStorage.removeItem(CONFIG_KEY);
  } catch {
    /* private mode */
  }
}

function api(cfg: Pick<SyncConfig, 'server' | 'key'>, path: string, init: RequestInit = {}) {
  const base = cfg.server.replace(/\/+$/, '');
  return fetch(`${base}/api/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${cfg.key}`, ...(init.headers ?? {}) },
  }).then(async (res) => {
    if (res.status === 401) throw new Error('The sync key was not accepted.');
    if (!res.ok) throw new Error(`Sync server error (${res.status}): ${(await res.text()).slice(0, 200)}`);
    return res;
  });
}

/** Check the key, save it, and run a first sync. */
export async function connect(key: string, server = '') {
  const cfg = { server, key: key.trim() };
  await api(cfg, 'ping');
  // Offer everything on this device to the server; it keeps whichever copy of each record is newer.
  await remoteTx([...SYNCED_TABLES], async () => {
    for (const t of SYNCED_TABLES) await db.table(t).toCollection().modify({ _d: 1 });
  });
  saveConfig({ ...cfg, lastSeq: 0 });
  await syncNow();
}

export function disconnect() {
  saveConfig(null);
  setState({ status: 'off' });
}

/** Link that connects another device when opened (the key is in the #fragment, which browsers never send to servers). */
export function pairingLink() {
  const cfg = getConfig();
  if (!cfg) return '';
  const origin = cfg.server || window.location.origin;
  return `${origin}/#/connect?key=${encodeURIComponent(cfg.key)}`;
}

const strip = (r: Row) => {
  const { _d, ...rest } = r;
  return rest;
};

/** Run a remote-change transaction (no dirty marks, no echo back to the server). */
function remoteTx<T>(tables: string[], fn: () => Promise<T>) {
  return db.transaction('rw', tables, async () => {
    (Dexie.currentTransaction as unknown as Record<string, boolean>)[REMOTE] = true;
    return fn();
  });
}

async function pushChanges(cfg: SyncConfig) {
  // Deletions first, so a re-created record pushed after wins.
  const tombs = await db.tomb.toArray();
  for (let i = 0; i < tombs.length; i += PUSH_BATCH) {
    const chunk = tombs.slice(i, i + PUSH_BATCH);
    await api(cfg, 'push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: chunk.map((t) => ({ tbl: t.tbl, key: t.key, deleted: true, u: t.u ?? Date.now() })) }),
    });
    await db.tomb.bulkDelete(chunk.map((t) => t.id));
  }

  for (const tbl of SYNCED_TABLES) {
    const table = db.table(tbl);
    const dirty = (await table.where('_d').equals(1).toArray()) as Row[];
    if (!dirty.length) continue;
    const keyField = KEY_FIELD[tbl];
    let done = 0;
    if (tbl === 'media') {
      for (const m of dirty) {
        setState({ status: 'syncing', detail: `Uploading audio ${++done} of ${dirty.length}` });
        const blob = m.blob as Blob;
        await api(cfg, `media/${encodeURIComponent(String(m.key))}`, {
          method: 'PUT',
          headers: { 'Content-Type': blob.type || 'application/octet-stream' },
          body: blob,
        }).catch((e: Error) => {
          // A file too big to sync stays on this device only.
          if (!/413/.test(e.message)) throw e;
        });
        await clearDirty(tbl, [m]);
      }
      continue;
    }
    for (let i = 0; i < dirty.length; i += PUSH_BATCH) {
      const chunk = dirty.slice(i, i + PUSH_BATCH);
      setState({ status: 'syncing', detail: `Uploading ${tbl} ${Math.min(i + PUSH_BATCH, dirty.length)} of ${dirty.length}` });
      await api(cfg, 'push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records: chunk.map((r) => ({ tbl, key: String(r[keyField]), data: strip(r), u: r._u ?? 0 })) }),
      });
      await clearDirty(tbl, chunk);
    }
  }
}

/** Clear the dirty mark, unless the record changed again while it was uploading. */
async function clearDirty(tbl: SyncedTable, rows: Row[]) {
  const keyField = KEY_FIELD[tbl];
  const table = db.table(tbl);
  await remoteTx([tbl], async () => {
    for (const r of rows) {
      const cur = (await table.get(r[keyField] as string)) as Row | undefined;
      if (cur && cur._u === r._u) await table.update(r[keyField] as string, { _d: 0 });
    }
  });
}

interface PulledRecord {
  tbl: SyncedTable;
  key: string;
  data: Row | null;
  deleted: boolean;
  seq: number;
}

async function pullChanges(cfg: SyncConfig): Promise<number> {
  let since = Math.max(0, cfg.lastSeq - OVERLAP);
  let maxSeq = cfg.lastSeq;
  let received = 0;
  const wantedMedia: string[] = [];
  for (;;) {
    const res = (await (await api(cfg, `pull?since=${since}`)).json()) as { records: PulledRecord[]; seq: number; more: boolean };
    received += res.records.length;
    if (res.records.length) setState({ status: 'syncing', detail: `Downloading changes (${received})` });
    const byTable = new Map<SyncedTable, PulledRecord[]>();
    for (const r of res.records) {
      if (!SYNCED_TABLES.includes(r.tbl)) continue;
      byTable.set(r.tbl, [...(byTable.get(r.tbl) ?? []), r]);
    }
    for (const [tbl, recs] of byTable) {
      const table = db.table(tbl);
      const keyField = KEY_FIELD[tbl];
      await remoteTx([tbl], async () => {
        const local = (await table.bulkGet(recs.map((r) => r.key))) as (Row | undefined)[];
        const puts: Row[] = [];
        const dels: string[] = [];
        recs.forEach((r, i) => {
          const mine = local[i];
          if (mine?._d === 1) return; // changed here since: ours wins, it's pushed next
          if (mine && r.data && (mine._u ?? 0) > ((r.data._u as number | undefined) ?? 0)) return; // ours is newer
          if (r.deleted) {
            if (mine) dels.push(r.key);
          } else if (tbl === 'media') {
            if (!mine) wantedMedia.push(r.key);
          } else if (r.data) {
            puts.push({ ...r.data, [keyField]: r.key, _d: 0 });
          }
        });
        if (puts.length) await table.bulkPut(puts);
        if (dels.length) await table.bulkDelete(dels);
      });
    }
    maxSeq = Math.max(maxSeq, res.seq);
    since = res.seq;
    if (!res.more) break;
  }

  await fetchMissingMedia(cfg, wantedMedia);
  return maxSeq;
}

const failedMedia = new Set<string>();
const isLocalFile = (f?: string) => !!f && !/^(https?:|data:|blob:)/.test(f);

/**
 * Download audio/images this device doesn't have yet: new ones from this pull, plus any file a word
 * refers to that is still missing (e.g. an earlier download was interrupted). Six at a time.
 */
async function fetchMissingMedia(cfg: SyncConfig, fromPull: string[]) {
  const have = new Set((await db.media.toCollection().primaryKeys()) as string[]);
  const wanted = new Set(fromPull.filter((k) => !have.has(k)));
  await db.items.each((it) => {
    for (const f of [it.audio, it.image]) {
      const k = `${it.courseId}/${f}`;
      if (isLocalFile(f) && !have.has(k)) wanted.add(k);
    }
  });
  const queue = [...wanted].filter((k) => !failedMedia.has(k));
  if (!queue.length) return;
  let done = 0;
  const worker = async () => {
    for (let key = queue.shift(); key; key = queue.shift()) {
      try {
        const res = await api(cfg, `media/${encodeURIComponent(key)}`);
        const blob = await res.blob();
        await remoteTx(['media'], () => db.media.put({ key, courseId: key.split('/')[0], blob, _d: 0 } as never));
      } catch {
        failedMedia.add(key); // not on the server (yet); try again next time the app starts
      }
      setState({ status: 'syncing', detail: `Downloading audio ${++done} of ${wanted.size}` });
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}

let running: Promise<void> | null = null;
let again = false;

export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      const cfg = getConfig();
      if (!cfg) {
        setState({ status: 'off' });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setState({ status: 'error', message: 'Offline: changes are saved here and will sync when you are back online.', lastSync: cfg.lastSync });
        return;
      }
      setState({ status: 'syncing' });
      try {
        await pushChanges(cfg);
        const lastSeq = await pullChanges(cfg);
        const latest = getConfig();
        if (latest && latest.key === cfg.key) saveConfig({ ...latest, lastSeq, lastSync: Date.now() });
        setState({ status: 'idle', lastSync: Date.now() });
      } catch (e) {
        setState({ status: 'error', message: (e as Error).message, lastSync: cfg.lastSync });
        return;
      }
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

let timer: ReturnType<typeof setTimeout> | undefined;
function scheduleSync(delay = 4000) {
  if (!getConfig()) return;
  clearTimeout(timer);
  timer = setTimeout(() => syncNow(), delay);
}

/** Start background sync: on launch, after changes, when the app comes back to the foreground, and every few minutes. */
export function startSync() {
  setLocalChangeListener(() => scheduleSync());
  const cfg = getConfig();
  setState(cfg ? { status: 'idle', lastSync: cfg.lastSync } : { status: 'off' });
  if (cfg) syncNow();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleSync(500);
    else if (getConfig()) syncNow(); // flush before the phone suspends the app
  });
  window.addEventListener('online', () => scheduleSync(500));
  setInterval(() => scheduleSync(0), 3 * 60 * 1000);
}
