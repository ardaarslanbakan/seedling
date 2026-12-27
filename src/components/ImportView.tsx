import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { go, query } from '../hooks';
import { CardDumpError, parseCsvFile, parseDelimited } from '../import/csv';
import { buildCourse, countCjk, countProgress, countRepeats, guessMapping, type ImportTable, type Mapping } from '../import/table';
import { LANGS } from '../audio';
import { Page } from './Layout';
import { Back, Upload } from './icons';

const DECK = /\.(apkg|colpkg)$/i;
const TABLE = /\.(csv|tsv|txt)$/i;
const MEDIA = /\.(mp3|m4a|ogg|oga|wav|webm|flac|aac|jpe?g|png|gif|webp|svg)$/i;

/** Read every file inside dropped folders. */
async function filesFromDrop(dt: DataTransfer): Promise<File[]> {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean) as FileSystemEntry[];
  if (!entries.length) return [...dt.files];
  const out: File[] = [];
  const walk = async (e: FileSystemEntry): Promise<void> => {
    if (e.isFile) {
      out.push(await new Promise<File>((res, rej) => (e as FileSystemFileEntry).file(res, rej)));
    } else if (e.isDirectory) {
      const reader = (e as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const b of batch) await walk(b);
      }
    }
  };
  for (const e of entries) await walk(e);
  return out;
}

function mediaLoader(media: Map<string, File>, fallback?: ImportTable['loadMedia']): ImportTable['loadMedia'] {
  if (!media.size) return fallback;
  return async (names) => {
    const result = fallback ? await fallback(names) : new Map<string, Blob>();
    for (const n of names) {
      const f = media.get(n);
      if (f && !result.has(n)) result.set(n, f);
    }
    return result;
  };
}

/** "# **My Course**" in a Memrise download's info.md -> course name. */
async function nameFromInfo(files: File[]) {
  const info = files.find((f) => /^info\.md$/i.test(f.name));
  if (!info) return undefined;
  const line = (await info.text()).split('\n').find((l) => l.startsWith('# '));
  return line?.replace(/^#\s*/, '').replace(/[*_]/g, '').trim() || undefined;
}

export default function ImportView() {
  const intoId = query('course') ?? undefined;
  const into = useLiveQuery(() => (intoId ? db.courses.get(intoId) : undefined), [intoId]);
  const [table, setTable] = useState<ImportTable | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [media, setMedia] = useState<Map<string, File>>(new Map());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [paste, setPaste] = useState('');
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement | null>(null);

  const load = async (files: File[]) => {
    setError('');
    const main = files.find((f) => DECK.test(f.name)) ?? files.find((f) => /\.csv$/i.test(f.name)) ?? files.find((f) => TABLE.test(f.name));
    if (!main) {
      setError('No .apkg, .csv or .txt file found there.');
      return;
    }
    const mediaFiles = new Map(files.filter((f) => MEDIA.test(f.name)).map((f) => [f.name, f]));
    setBusy(main.size > 20e6 ? `Reading ${main.name} (${Math.round(main.size / 1e6)} MB)…` : 'Reading file…');
    try {
      let t: ImportTable;
      if (DECK.test(main.name)) {
        const { parseApkg } = await import('../import/anki');
        t = await parseApkg(main, main.name);
      } else {
        t = await parseCsvFile(main);
      }
      const nice = await nameFromInfo(files);
      if (nice) t.name = nice;
      t.loadMedia = mediaLoader(mediaFiles, t.loadMedia);
      setMedia(mediaFiles);
      setFile(main);
      setTable(t);
    } catch (e) {
      if (!(e instanceof CardDumpError)) console.error(e);
      setError((e as Error).message || 'Could not read that file.');
    } finally {
      setBusy('');
    }
  };

  const back = intoId ? `#/c/${intoId}` : '#/';

  return (
    <Page
      nav={
        <a className="btn ghost small" href={back}>
          <Back /> <span>{into ? into.name : 'Courses'}</span>
        </a>
      }
    >
      {!table ? (
        <div className="stack" style={{ maxWidth: 680 }}>
          <h1>{into ? `Import into ${into.name}` : 'Import words'}</h1>
          <div
            className={`card drop ${over ? 'over' : ''}`}
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setOver(false);
              setBusy('Reading files…');
              load(await filesFromDrop(e.dataTransfer));
            }}
          >
            <Upload width={36} height={36} style={{ color: 'var(--leaf)' }} />
            <h2 style={{ margin: '8px 0 4px' }}>Drop a file or folder here, or click to choose</h2>
            <div className="faint">Anki decks (.apkg), CSV or tab-separated text, or a whole Memrise course download folder (with its audio)</div>
            <input
              ref={input}
              type="file"
              hidden
              multiple
              accept=".csv,.tsv,.txt,.apkg,.colpkg,.md,audio/*,image/*,text/csv,text/plain"
              onChange={(e) => e.target.files?.length && load([...e.target.files])}
            />
          </div>
          <div className="row">
            <button className="btn small" onClick={() => folderInput.current?.click()}>
              Choose a folder…
            </button>
            <input
              ref={(el) => {
                folderInput.current = el;
                el?.setAttribute('webkitdirectory', '');
              }}
              type="file"
              hidden
              multiple
              onChange={(e) => e.target.files?.length && load([...e.target.files])}
            />
            <span className="faint">To bring audio along with a CSV, pick the folder that holds both.</span>
          </div>
          {busy && <div className="faint">{busy}</div>}
          {error && <div className="error">{error}</div>}
          <div className="card stack">
            <h3>…or paste a list</h3>
            <textarea className="input" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'word, meaning\nhola, hello\ngracias, thank you'} />
            <div>
              <button
                className="btn"
                disabled={!paste.trim()}
                onClick={() => {
                  setMedia(new Map());
                  setTable(parseDelimited(paste, 'Pasted words'));
                }}
              >
                Continue
              </button>
            </div>
          </div>
          <p className="faint">
            Tip: Google Sheets → File → Download → Comma-separated values. Columns can be in any order; you'll pick which is which next. A column called
            "Level" splits words into levels.
          </p>
        </div>
      ) : (
        <MapStep
          table={table}
          mediaCount={media.size}
          intoId={intoId}
          intoName={into?.name}
          onBack={() => {
            setTable(null);
            setFile(null);
          }}
          onHeaderToggle={
            table.source === 'csv'
              ? async (header) => {
                  const t = file ? await parseCsvFile(file, header) : parseDelimited(paste, 'Pasted words', header);
                  t.name = table.name;
                  t.loadMedia = mediaLoader(media);
                  setTable(t);
                }
              : undefined
          }
        />
      )}
    </Page>
  );
}

function langFor(label?: string) {
  if (!label) return '';
  const l = label.toLowerCase();
  return LANGS.find(([code, name]) => code && name.toLowerCase().startsWith(l))?.[0] ?? '';
}

function MapStep({
  table,
  mediaCount,
  intoId,
  intoName,
  onBack,
  onHeaderToggle,
}: {
  table: ImportTable;
  mediaCount: number;
  intoId?: string;
  intoName?: string;
  onBack: () => void;
  onHeaderToggle?: (header: boolean) => void;
}) {
  const [map, setMap] = useState<Mapping>(() => guessMapping(table.columns, table.rows.slice(0, 200)));
  const [name, setName] = useState(table.name);
  const [wordLabel, setWordLabel] = useState(table.labels?.word ?? table.columns[map.word] ?? 'Word');
  const [defLabel, setDefLabel] = useState(table.labels?.definition ?? table.columns[map.definition] ?? 'Meaning');
  const [lang, setLang] = useState(() => langFor(table.labels?.word ?? table.columns[map.word]));
  const [levelSize, setLevelSize] = useState(20);
  const [useGroups, setUseGroups] = useState(!!table.groups);
  const [importProgress, setImportProgress] = useState(true);
  const [skipRepeats, setSkipRepeats] = useState(true);
  const [stripCjk, setStripCjk] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<string>('');
  const hasHeader = !table.columns.every((c, i) => c === `Column ${i + 1}`);

  const valid = useMemo(() => table.rows.filter((r) => r[map.word]?.trim() && r[map.definition]?.trim()).length, [table, map]);
  const cjk = useMemo(() => countCjk(table, map), [table, map]);
  const repeats = useMemo(() => countRepeats(table, map), [table, map]);
  const learned = useMemo(() => countProgress(table, map.progress), [table, map.progress]);
  const levelCount = useMemo(() => {
    if (map.level !== undefined) return new Set(table.rows.map((r) => r[map.level!])).size;
    if (table.groups && useGroups) return new Set(table.groups).size;
    return Math.ceil(valid / levelSize);
  }, [table, map.level, useGroups, valid, levelSize]);
  const mediaRefs = useMemo(() => {
    const names = new Set<string>();
    table.rows.forEach((r, i) => {
      const a = (map.audio !== undefined ? r[map.audio]?.trim() : '') || table.audio?.[i];
      if (a) names.add(a);
      if (table.images?.[i]) names.add(table.images[i]!);
    });
    return names.size;
  }, [table, map.audio]);

  const setCol = (key: keyof Mapping, v: string) => {
    const n = v === '' ? undefined : Number(v);
    setMap((m) => ({ ...m, [key]: n }));
    if (key === 'word' && n !== undefined && hasHeader && !table.labels?.word) setWordLabel(table.columns[n]);
    if (key === 'definition' && n !== undefined && hasHeader && !table.labels?.definition) setDefLabel(table.columns[n]);
  };
  const toggleExtra = (i: number, on: boolean) => setMap((m) => ({ ...m, extras: on ? [...(m.extras ?? []), i].sort((a, b) => a - b) : (m.extras ?? []).filter((x) => x !== i) }));

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await buildCourse(table, map, {
        name: name.trim() || table.name,
        wordLabel,
        defLabel,
        wordLang: lang,
        levelSize,
        useGroups,
        importProgress,
        skipRepeats,
        stripCjk: cjk > 0 && stripCjk,
        intoCourseId: intoId,
      });
      if (intoId) {
        setDone(
          `Added ${r.added} new word${r.added === 1 ? '' : 's'}. ${r.matched} were already in the course` +
            (r.progress ? `, and ${r.progress} now carry your Memrise progress.` : '.') +
            (r.duplicates ? ` ${r.duplicates} repeated entries in the file were skipped.` : ''),
        );
        setBusy(false);
      } else go(`c/${r.course.id}`);
    } catch (e) {
      console.error(e);
      setError((e as Error).message);
      setBusy(false);
    }
  };

  if (done)
    return (
      <div className="card stack" style={{ maxWidth: 560 }}>
        <h1>Import finished</h1>
        <p className="muted">{done}</p>
        <div>
          <a className="btn primary" href={`#/c/${intoId}`}>
            Back to {intoName}
          </a>
        </div>
      </div>
    );

  const select = (key: keyof Mapping, label: string, optional = true) => (
    <label className="field">
      {label}
      <select className="input" value={(map[key] as number | undefined) ?? ''} onChange={(e) => setCol(key, e.target.value)}>
        {optional && <option value="">— none —</option>}
        {table.columns.map((c, i) => (
          <option key={i} value={i}>
            {c}
          </option>
        ))}
      </select>
    </label>
  );

  const highlight = new Map<number, string>([
    [map.word, 'var(--leaf-soft)'],
    [map.definition, 'var(--sun-soft)'],
  ]);
  const hidden = new Set([map.progress, ...table.columns.map((c, i) => (/meta$/i.test(c) ? i : -1))]);
  const shown = table.columns.map((_, i) => i).filter((i) => !hidden.has(i));
  const extraChoices = shown.filter((i) => i !== map.word && i !== map.definition && i !== map.level && i !== map.audio && i !== map.mem);

  return (
    <div className="stack">
      <div className="row">
        <button className="btn ghost small" onClick={onBack}>
          <Back /> Choose another file
        </button>
      </div>
      <h1>Match up the columns</h1>
      <div className="card stack">
        <div className="map-grid">
          {select('word', 'Word you are learning', false)}
          {select('definition', 'Its meaning', false)}
          {select('level', table.groups ? 'Level column (optional)' : 'Level (optional)')}
          {select('alts', 'Other accepted spellings')}
          {select('mem', 'Mnemonic / notes')}
          {table.source === 'csv' && select('audio', 'Audio')}
        </div>
        {extraChoices.length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>Show as extra info on the card</div>
            <div className="row" style={{ gap: 16 }}>
              {extraChoices.map((i) => (
                <label key={i} className="check">
                  <input type="checkbox" checked={map.extras?.includes(i) ?? false} onChange={(e) => toggleExtra(i, e.target.checked)} />
                  {table.columns[i]}
                </label>
              ))}
            </div>
          </div>
        )}
        {onHeaderToggle && !table.columns.some((c) => /meta$/i.test(c)) && (
          <label className="check">
            <input type="checkbox" checked={hasHeader} onChange={(e) => onHeaderToggle(e.target.checked)} />
            First row is column names
          </label>
        )}
      </div>

      <div className="card preview">
        <table>
          <thead>
            <tr>
              {shown.map((i) => (
                <th key={i} style={{ background: highlight.get(i) }}>
                  {table.columns[i]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.slice(0, 8).map((r, ri) => (
              <tr key={ri}>
                {shown.map((i) => (
                  <td key={i} style={{ background: highlight.get(i) }}>
                    {r[i]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card stack">
        {!intoId ? (
          <>
            <label className="field">
              Course name
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <div className="map-grid">
              <label className="field">
                Learning column name
                <input className="input" value={wordLabel} onChange={(e) => setWordLabel(e.target.value)} />
              </label>
              <label className="field">
                Meaning column name
                <input className="input" value={defLabel} onChange={(e) => setDefLabel(e.target.value)} />
              </label>
              <label className="field">
                Read words aloud in
                <select className="input" value={lang} onChange={(e) => setLang(e.target.value)}>
                  {LANGS.map(([v, n]) => (
                    <option key={v} value={v}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </>
        ) : (
          <div className="faint">
            Words will be added to {intoName}. Words already in the course are matched, not duplicated; levels with the same name are merged.
          </div>
        )}
        {map.level === undefined && (
          <div className="row">
            {table.groups && (
              <label className="check">
                <input type="checkbox" checked={useGroups} onChange={(e) => setUseGroups(e.target.checked)} />
                {table.groupSource === 'tag' ? 'Use the level tags as levels' : 'One level per Anki subdeck'}
              </label>
            )}
            {!(table.groups && useGroups) && (
              <label className="field" style={{ width: 200 }}>
                Words per level
                <select className="input" value={levelSize} onChange={(e) => setLevelSize(Number(e.target.value))}>
                  {[10, 15, 20, 25, 30, 50].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        {cjk > 0 && (
          <label className="check">
            <input type="checkbox" checked={stripCjk} onChange={(e) => setStripCjk(e.target.checked)} />
            Remove Chinese / Japanese / Korean text from {cjk} meanings (e.g. "shy 害羞的" becomes "shy")
          </label>
        )}
        {repeats > 0 && (
          <label className="check">
            <input type="checkbox" checked={skipRepeats} onChange={(e) => setSkipRepeats(e.target.checked)} />
            Learn each word once: skip {repeats} entries that repeat a word and meaning from an earlier level
          </label>
        )}
        {learned > 0 && (
          <label className="check">
            <input type="checkbox" checked={importProgress} onChange={(e) => setImportProgress(e.target.checked)} />
            Bring over my Memrise progress ({learned} words learned, plus ignored and difficult marks)
          </label>
        )}
        <div className="row">
          <button className="btn primary big" disabled={busy || !valid} onClick={run}>
            {busy ? 'Importing…' : `Import ${skipRepeats ? valid - repeats : valid} words`}
          </button>
          <span className="faint">
            {levelCount} level{levelCount === 1 ? '' : 's'}
            {mediaRefs > 0 && (table.source === 'anki' ? ` · ${mediaRefs} audio / image files` : mediaCount ? ` · audio from ${mediaCount} files in the folder` : ` · ${mediaRefs} audio files are referenced but weren't included — drop the whole folder to bring them`)}
          </span>
          {valid < table.rows.length && <span className="faint">{table.rows.length - valid} rows skipped (empty word or meaning)</span>}
        </div>
        {error && <div className="error">{error}</div>}
      </div>
    </div>
  );
}
