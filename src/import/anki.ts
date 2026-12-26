import JSZip from 'jszip';
import { decompress } from 'fzstd';
import initSqlJs, { type Database } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import type { ImportTable } from './table';
import { cleanField } from './clean';

export { cleanField };

const isZstd = (b: Uint8Array) => b.length > 4 && b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd;
const unz = (b: Uint8Array) => (isZstd(b) ? decompress(b) : b);

const MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  wav: 'audio/wav',
  webm: 'audio/webm',
  flac: 'audio/flac',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};
const mimeOf = (name: string) => MIME[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

/** Minimal protobuf reader for the new-format `media` index (MediaEntries { repeated MediaEntry entries = 1 }). */
export function parseMediaEntries(buf: Uint8Array): string[] {
  let pos = 0;
  const varint = (b: Uint8Array) => {
    let result = 0;
    let shift = 0;
    for (;;) {
      if (pos >= b.length) throw new Error('Unexpected end of the media index');
      const byte = b[pos++];
      result += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) return result;
      shift += 7;
    }
  };
  const skip = (b: Uint8Array, wire: number) => {
    if (wire === 0) varint(b);
    else if (wire === 1) pos += 8;
    else if (wire === 2) {
      // Read the length first: `pos += varint(b)` would use pos from before varint advanced it.
      const len = varint(b);
      pos += len;
    } else if (wire === 5) pos += 4;
    else throw new Error(`Unsupported protobuf wire type ${wire}`);
  };
  const names: string[] = [];
  const dec = new TextDecoder();
  while (pos < buf.length) {
    const tag = varint(buf);
    if (tag >>> 3 === 1 && (tag & 7) === 2) {
      const len = varint(buf);
      const end = pos + len;
      let name = '';
      while (pos < end) {
        const t = varint(buf);
        if (t >>> 3 === 1 && (t & 7) === 2) {
          const l = varint(buf);
          name = dec.decode(buf.subarray(pos, pos + l));
          pos += l;
        } else skip(buf, t & 7);
      }
      pos = end;
      names.push(name);
    } else skip(buf, tag & 7);
  }
  return names;
}

let sqlPromise: ReturnType<typeof initSqlJs> | null = null;
const getSql = () => (sqlPromise ??= initSqlJs({ locateFile: () => wasmUrl }));

function rows(dbx: Database, sql: string): unknown[][] {
  const res = dbx.exec(sql);
  return res[0]?.values ?? [];
}

export async function parseApkg(file: File | Blob, fileName = 'Anki deck'): Promise<ImportTable> {
  const zip = await JSZip.loadAsync(file);
  const colFile = zip.file('collection.anki21b') ?? zip.file('collection.anki21') ?? zip.file('collection.anki2');
  if (!colFile) throw new Error('This file has no Anki collection inside. Is it an .apkg or .colpkg file?');
  const bytes = unz(await colFile.async('uint8array'));
  const SQL = await getSql();
  let dbx = new SQL.Database(bytes);
  // Newer Anki collections declare a custom "unicase" collation that plain SQLite doesn't have,
  // which makes those tables unreadable. Strip it from the schema and reopen.
  if (Number(rows(dbx, "SELECT count(*) FROM sqlite_master WHERE sql LIKE '%unicase%'")[0]?.[0] ?? 0) > 0) {
    dbx.exec("PRAGMA writable_schema=ON; UPDATE sqlite_master SET sql=replace(sql,' COLLATE unicase','') WHERE sql LIKE '%unicase%'; PRAGMA writable_schema=OFF;");
    const fixed = dbx.export();
    dbx.close();
    dbx = new SQL.Database(fixed);
  }

  try {
    const tables = new Set(rows(dbx, "SELECT name FROM sqlite_master WHERE type='table'").map((r) => String(r[0])));
    const fieldNames = new Map<string, string[]>(); // notetype id -> field names
    const deckNames = new Map<string, string>();

    if (tables.has('notetypes') && tables.has('fields')) {
      for (const [ntid, , name] of rows(dbx, 'SELECT ntid, ord, name FROM fields ORDER BY ntid, ord')) {
        const k = String(ntid);
        if (!fieldNames.has(k)) fieldNames.set(k, []);
        fieldNames.get(k)!.push(String(name));
      }
      for (const [id, name] of rows(dbx, 'SELECT id, name FROM decks')) deckNames.set(String(id), String(name).split('\x1f').join('::'));
    } else {
      const [models, decks] = rows(dbx, 'SELECT models, decks FROM col')[0] ?? [];
      const m = JSON.parse(String(models ?? '{}')) as Record<string, { flds: { name: string; ord: number }[] }>;
      for (const [id, model] of Object.entries(m)) {
        fieldNames.set(id, model.flds.slice().sort((a, b) => a.ord - b.ord).map((f) => f.name));
      }
      const d = JSON.parse(String(decks ?? '{}')) as Record<string, { name: string }>;
      for (const [id, deck] of Object.entries(d)) deckNames.set(id, deck.name);
    }

    const noteDeck = new Map<string, string>();
    for (const [nid, did] of rows(dbx, 'SELECT nid, did FROM cards ORDER BY ord DESC')) noteDeck.set(String(nid), String(did));

    const notes = rows(dbx, 'SELECT id, mid, flds, tags FROM notes ORDER BY id');
    if (!notes.length) throw new Error('This deck has no notes.');

    // Only offer fields from note types the deck actually uses (Anki ships unused stock types).
    const usedTypes = new Set(notes.map((n) => String(n[1])));
    const columns: string[] = [];
    const colIndex = new Map<string, number>();
    for (const [id, names] of fieldNames)
      if (usedTypes.has(id))
        for (const n of names)
          if (!colIndex.has(n)) {
            colIndex.set(n, columns.length);
            columns.push(n);
          }

    const out: string[][] = [];
    const deckGroups: string[] = [];
    const tagGroups: string[] = [];
    const audio: (string | undefined)[] = [];
    const images: (string | undefined)[] = [];
    const cellAlts: Record<number, string[]>[] = [];
    for (const [nid, mid, flds, tags] of notes) {
      const names = fieldNames.get(String(mid)) ?? [];
      const raw = String(flds).split('\x1f');
      const row = new Array<string>(columns.length).fill('');
      let sound: string | undefined;
      let image: string | undefined;
      const ra: Record<number, string[]> = {};
      raw.forEach((f, i) => {
        const name = names[i] ?? `Field ${i + 1}`;
        if (!colIndex.has(name)) {
          colIndex.set(name, columns.length);
          columns.push(name);
          row.push('');
        }
        const c = cleanField(f);
        row[colIndex.get(name)!] = c.text;
        if (c.alts.length) ra[colIndex.get(name)!] = c.alts;
        sound ??= c.sounds[0];
        image ??= c.images[0];
      });
      out.push(row);
      cellAlts.push(ra);
      deckGroups.push(deckNames.get(noteDeck.get(String(nid)) ?? '') ?? '');
      const tagList = String(tags ?? '').trim().split(/\s+/).filter(Boolean);
      tagGroups.push(tagList.find((t) => t.includes('::')) ?? tagList[0] ?? '');
      audio.push(sound);
      images.push(image);
    }

    // The new format ships a placeholder legacy collection that only says "please update".
    if (out.length === 1 && /update to the latest anki/i.test(out[0].join(' '))) {
      throw new Error('This deck was exported in a format this importer could not read. In Anki, export again with "Support older Anki versions" ticked.');
    }

    let mediaNames: string[] = [];
    const mediaFile = zip.file('media');
    if (mediaFile) {
      const mb = unz(await mediaFile.async('uint8array'));
      if (mb[0] === 0x7b /* { */) {
        const map = JSON.parse(new TextDecoder().decode(mb)) as Record<string, string>;
        for (const [k, v] of Object.entries(map)) mediaNames[Number(k)] = v;
      } else {
        mediaNames = parseMediaEntries(mb);
      }
    }
    const indexOf = new Map(mediaNames.map((n, i) => [n, i]));

    // Levels come from subdecks when there are several, otherwise from hierarchical tags
    // (how Memrise course exports mark levels).
    let groups: string[] | undefined;
    let groupSource: ImportTable['groupSource'];
    if (new Set(deckGroups).size > 1) {
      groups = deckGroups;
      groupSource = 'deck';
    } else if (new Set(tagGroups).size > 1 && tagGroups.filter(Boolean).length >= out.length / 2) {
      groups = tagGroups;
      groupSource = 'tag';
    }
    return {
      source: 'anki',
      name: fileName.replace(/\.(apkg|colpkg)$/i, ''),
      columns,
      rows: out.map((r) => (r.length < columns.length ? [...r, ...new Array(columns.length - r.length).fill('')] : r)),
      groups,
      groupSource,
      cellAlts: cellAlts.some((r) => Object.keys(r).length) ? cellAlts : undefined,
      audio,
      images,
      loadMedia: async (names) => {
        const result = new Map<string, Blob>();
        for (const name of names) {
          const idx = indexOf.get(name);
          const entry = idx !== undefined ? zip.file(String(idx)) : zip.file(name);
          if (!entry) continue;
          const data = unz(await entry.async('uint8array'));
          result.set(name, new Blob([data], { type: mimeOf(name) }));
        }
        return result;
      },
    };
  } finally {
    dbx.close();
  }
}
