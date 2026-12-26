import Papa from 'papaparse';
import { looksLikeHeader, type ImportTable } from './table';
import { cleanField } from './clean';

const SEPARATORS: Record<string, string> = { tab: '\t', comma: ',', semicolon: ';', pipe: '|', space: ' ', colon: ':' };

export class CardDumpError extends Error {}

const CARD_DUMP_MESSAGE =
  'This is an Anki "Cards in Plain Text" export: every card has the whole card design baked in, and it has no levels. ' +
  'Import the .apkg file instead (in Anki: File → Export → Anki Deck Package, include media), ' +
  'or the folder from the Memrise course download.';

/** Anki's "Notes/Cards in Plain Text" exports start with #key:value lines. */
function readDirectives(text: string) {
  const d: Record<string, string> = {};
  let pos = 0;
  while (text[pos] === '#') {
    const end = text.indexOf('\n', pos);
    const line = text.slice(pos + 1, end < 0 ? undefined : end).replace(/\r$/, '');
    const m = line.match(/^([a-z ]+):(.*)$/i);
    if (!m) break;
    d[m[1].trim().toLowerCase()] = m[2];
    pos = end < 0 ? text.length : end + 1;
  }
  return { directives: d, body: text.slice(pos) };
}

export function isCardDump(sample: string) {
  return /^#html:true/m.test(sample.slice(0, 2000)) && /class=""?card-content/.test(sample);
}

export function parseDelimited(text: string, name: string, header?: boolean): ImportTable {
  const clean = text.replace(/^﻿/, '');
  if (isCardDump(clean.slice(0, 200_000))) throw new CardDumpError(CARD_DUMP_MESSAGE);
  const { directives, body } = readDirectives(clean);
  const sep = directives.separator?.trim();
  const delimiter = sep ? (SEPARATORS[sep.toLowerCase()] ?? sep) : undefined;

  const parsed = Papa.parse<string[]>(body, { skipEmptyLines: 'greedy', delimiter });
  const all = parsed.data.filter((r) => r.some((c) => c && c.trim()));
  const width = Math.max(0, ...all.map((r) => r.length));

  let columns: string[];
  let rows: string[][];
  const declared = directives.columns?.split(delimiter ?? ',').map((c) => c.trim());
  if (declared && declared.length >= 2) {
    columns = Array.from({ length: width }, (_, i) => declared[i] || `Column ${i + 1}`);
    rows = all;
  } else {
    const hasHeader = header ?? looksLikeHeader(all[0]);
    columns = hasHeader
      ? Array.from({ length: width }, (_, i) => (all[0][i] ?? '').trim() || `Column ${i + 1}`)
      : Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
    rows = hasHeader ? all.slice(1) : all;
    const tagsCol = Number(directives['tags column']);
    if (tagsCol && !hasHeader && columns[tagsCol - 1]) columns[tagsCol - 1] = 'Tags';
  }

  // Strip HTML and pull out [sound:...] / <img> references, but leave JSON cells alone.
  const html = directives.html?.trim() === 'true';
  const audio: (string | undefined)[] = [];
  const images: (string | undefined)[] = [];
  const cellAlts: Record<number, string[]>[] = [];
  let anyMedia = false;
  let anyAlts = false;
  rows = rows.map((r) => {
    let sound: string | undefined;
    let image: string | undefined;
    const ra: Record<number, string[]> = {};
    const out = r.map((c, ci) => {
      if (!c || c[0] === '{' || (c[0] === '[' && !c.startsWith('[sound:'))) return c ?? '';
      if (!html && !c.includes('[sound:') && !/&\w+;|<\w/.test(c)) return c;
      const f = cleanField(c);
      sound ??= f.sounds[0];
      image ??= f.images[0];
      if (f.alts.length) {
        ra[ci] = f.alts;
        anyAlts = true;
      }
      return f.text;
    });
    if (sound || image) anyMedia = true;
    audio.push(sound);
    images.push(image);
    cellAlts.push(ra);
    return out;
  });

  // Memrise course downloads carry the two language names in a JSON meta column.
  let labels: ImportTable['labels'];
  const metaCol = columns.findIndex((c) => /meta$/i.test(c));
  if (metaCol >= 0) {
    try {
      const m = JSON.parse(rows.find((r) => r[metaCol])?.[metaCol] ?? '');
      if (m && (m.learnable || m.definition)) labels = { word: m.learnable, definition: m.definition };
    } catch {
      /* not JSON */
    }
  }

  return { source: 'csv', name, columns, rows, audio: anyMedia ? audio : undefined, images: anyMedia ? images : undefined, cellAlts: anyAlts ? cellAlts : undefined, labels };
}

export async function parseCsvFile(file: File, header?: boolean): Promise<ImportTable> {
  const head = await file.slice(0, 200_000).text();
  if (isCardDump(head.replace(/^﻿/, ''))) throw new CardDumpError(CARD_DUMP_MESSAGE);
  const text = await file.text();
  return parseDelimited(text, file.name.replace(/\.(csv|tsv|txt)$/i, ''), header);
}
