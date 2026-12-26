/**
 * Seedling sync server: serves the built app and a tiny sync API backed by D1.
 *
 * Every request to /api needs `Authorization: Bearer <SYNC_KEY>`.
 *  POST /api/push        { records: [{ tbl, key, data, deleted }] } -> { seq }
 *  GET  /api/pull?since= -> { records: [{ tbl, key, data, deleted, seq }], seq, more }
 *  PUT  /api/media/:key  raw bytes (Content-Type kept)
 *  GET  /api/media/:key  raw bytes
 *  GET  /api/ping        -> { ok: true }
 */

interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  SYNC_KEY: string;
}

const TABLES = new Set(['courses', 'levels', 'items', 'progress', 'days', 'settings', 'media']);
const PULL_LIMIT = 1000;
const MAX_MEDIA = 1_900_000; // D1 values are capped at 2 MB

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

function authorized(req: Request, env: Env) {
  const got = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const want = env.SYNC_KEY ?? '';
  if (!want || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

/** Strictly increasing-ish sequence numbers: milliseconds * 1000 + position in the request. */
const seqBase = () => Date.now() * 1000;

interface PushRecord {
  tbl: string;
  key: string;
  data?: unknown;
  deleted?: boolean;
  /** Edit time on the device; an older edit never overwrites a newer one. */
  u?: number;
}

async function push(req: Request, env: Env) {
  const body = (await req.json()) as { records?: PushRecord[] };
  const records = (body.records ?? []).filter((r) => TABLES.has(r.tbl) && typeof r.key === 'string' && r.key);
  const base = seqBase();
  const stmt = env.DB.prepare(
    'INSERT INTO records (tbl, key, data, deleted, seq, u) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ' +
      'ON CONFLICT (tbl, key) DO UPDATE SET data = excluded.data, deleted = excluded.deleted, seq = excluded.seq, u = excluded.u WHERE excluded.u >= records.u',
  );
  const statements: D1PreparedStatement[] = records.map((r, i) =>
    stmt.bind(r.tbl, r.key, r.deleted ? null : JSON.stringify(r.data ?? null), r.deleted ? 1 : 0, base + i, Number(r.u) || Date.now()),
  );
  for (const r of records) if (r.tbl === 'media' && r.deleted) statements.push(env.DB.prepare('DELETE FROM media WHERE key = ?1').bind(r.key));
  for (let i = 0; i < statements.length; i += 200) await env.DB.batch(statements.slice(i, i + 200));
  return json({ seq: base + records.length - 1, count: records.length });
}

async function pull(url: URL, env: Env) {
  const since = Number(url.searchParams.get('since') ?? 0) || 0;
  const { results } = await env.DB.prepare('SELECT tbl, key, data, deleted, seq FROM records WHERE seq > ?1 ORDER BY seq LIMIT ?2')
    .bind(since, PULL_LIMIT)
    .all<{ tbl: string; key: string; data: string | null; deleted: number; seq: number }>();
  const records = results.map((r) => ({ tbl: r.tbl, key: r.key, deleted: !!r.deleted, seq: r.seq, data: r.data ? JSON.parse(r.data) : null }));
  return json({ records, seq: records.length ? records[records.length - 1].seq : since, more: records.length === PULL_LIMIT });
}

async function putMedia(key: string, req: Request, env: Env) {
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength > MAX_MEDIA) return json({ error: 'File too large to sync' }, 413);
  const type = req.headers.get('Content-Type') || 'application/octet-stream';
  const meta = { key, courseId: key.split('/')[0], type, size: bytes.byteLength };
  await env.DB.batch([
    env.DB.prepare('INSERT INTO media (key, type, bytes) VALUES (?1, ?2, ?3) ON CONFLICT (key) DO UPDATE SET type = excluded.type, bytes = excluded.bytes').bind(key, type, bytes),
    env.DB.prepare(
      "INSERT INTO records (tbl, key, data, deleted, seq, u) VALUES ('media', ?1, ?2, 0, ?3, ?4) ON CONFLICT (tbl, key) DO UPDATE SET data = excluded.data, deleted = 0, seq = excluded.seq, u = excluded.u",
    ).bind(key, JSON.stringify(meta), seqBase(), Date.now()),
  ]);
  return json({ ok: true });
}

async function getMedia(key: string, env: Env) {
  const row = await env.DB.prepare('SELECT type, bytes FROM media WHERE key = ?1').bind(key).first<{ type: string; bytes: ArrayBuffer }>();
  if (!row) return json({ error: 'Not found' }, 404);
  return new Response(new Uint8Array(row.bytes), { headers: { 'Content-Type': row.type, 'Cache-Control': 'private, max-age=31536000', ...CORS } });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (!authorized(req, env)) return json({ error: 'Wrong or missing sync key' }, 401);
    try {
      if (url.pathname === '/api/ping') return json({ ok: true });
      if (url.pathname === '/api/push' && req.method === 'POST') return await push(req, env);
      if (url.pathname === '/api/pull' && req.method === 'GET') return await pull(url, env);
      const m = url.pathname.match(/^\/api\/media\/(.+)$/);
      if (m) {
        const key = decodeURIComponent(m[1]);
        if (req.method === 'PUT') return await putMedia(key, req, env);
        if (req.method === 'GET') return await getMedia(key, env);
      }
      return json({ error: 'Not found' }, 404);
    } catch (e) {
      return json({ error: (e as Error).message }, 500);
    }
  },
};
