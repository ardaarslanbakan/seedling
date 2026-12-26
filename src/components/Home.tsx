import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setSetting, type Course } from '../db';
import { countItems, go, useNow, useToday } from '../hooks';
import { formatDue } from '../srs';
import { Page } from './Layout';
import { Alert, Download, Drop, Logo, Plus, Upload } from './icons';
import { SyncPanel } from './SyncPanel';

export default function Home() {
  const now = useNow();
  const data = useLiveQuery(async () => {
    const [courses, items, progress] = await Promise.all([db.courses.orderBy('updatedAt').reverse().toArray(), db.items.toArray(), db.progress.toArray()]);
    const pmap = new Map(progress.map((p) => [p.itemId, p]));
    return courses.map((c) => ({ course: c, counts: countItems(items.filter((i) => i.courseId === c.id), pmap, now) }));
  }, [now]);

  if (!data) return <Page>{null}</Page>;

  return (
    <Page>
      <div className="stack">
        {data.length === 0 ? (
          <div className="card empty">
            <Logo />
            <h1>Grow a vocabulary garden</h1>
            <p className="muted" style={{ maxWidth: 460, margin: '8px auto 20px' }}>
              Bring in a word list from a spreadsheet or an Anki deck, or build a course yourself. Seedling teaches each word with quick tests, then
              brings it back for review just before you'd forget it.
            </p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <a className="btn primary big" href="#/import">
                <Upload /> Import words
              </a>
              <a className="btn big" href="#/new">
                <Plus /> Create a course
              </a>
            </div>
          </div>
        ) : (
          <>
            <div className="row">
              <h1>Your courses</h1>
              <div className="spacer" />
              <a className="btn" href="#/import">
                <Upload /> Import
              </a>
              <a className="btn primary" href="#/new">
                <Plus /> New course
              </a>
            </div>
            <div className="grid">
              {data.map(({ course, counts }) => (
                <CourseCard key={course.id} course={course} counts={counts} now={now} />
              ))}
            </div>
          </>
        )}
        <div className="card" style={{ marginTop: 24 }}>
          <SyncPanel />
        </div>
        <Settings />
      </div>
    </Page>
  );
}

function CourseCard({ course, counts, now }: { course: Course; counts: ReturnType<typeof countItems>; now: number }) {
  const pct = counts.total ? (counts.planted / counts.total) * 100 : 0;
  return (
    <div className="card course-card" onClick={() => go(`c/${course.id}`)} role="link" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && go(`c/${course.id}`)}>
      <div className="title">{course.name}</div>
      <div className="faint">
        {counts.planted} of {counts.total} words learned
      </div>
      <div className="bar">
        <span className="planted" style={{ width: `${pct}%` }} />
      </div>
      <div className="row" style={{ gap: 6 }}>
        {counts.due > 0 ? (
          <span className="badge water">
            <Drop width={14} height={14} /> {counts.due} to review
          </span>
        ) : counts.nextDue ? (
          <span className="badge">Next review in {formatDue(counts.nextDue, now)}</span>
        ) : null}
        {counts.difficult > 0 && (
          <span className="badge bad">
            <Alert width={14} height={14} /> {counts.difficult}
          </span>
        )}
        {counts.planted < counts.total && <span className="badge leaf">{counts.total - counts.planted} new</span>}
      </div>
    </div>
  );
}

function Settings() {
  const today = useToday();
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');

  const exportBackup = async () => {
    const dump = {
      app: 'seedling',
      version: 1,
      exportedAt: new Date().toISOString(),
      courses: await db.courses.toArray(),
      levels: await db.levels.toArray(),
      items: await db.items.toArray(),
      progress: await db.progress.toArray(),
      days: await db.days.toArray(),
      settings: await db.settings.toArray(),
    };
    const blob = new Blob([JSON.stringify(dump)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `seedling-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importBackup = async (f: File) => {
    try {
      const dump = JSON.parse(await f.text());
      if (dump.app !== 'seedling') throw new Error('Not a Seedling backup file.');
      if (!confirm('Restore this backup? Courses with the same ID will be overwritten; other courses stay.')) return;
      await db.transaction('rw', [db.courses, db.levels, db.items, db.progress, db.days, db.settings], async () => {
        await db.courses.bulkPut(dump.courses ?? []);
        await db.levels.bulkPut(dump.levels ?? []);
        await db.items.bulkPut(dump.items ?? []);
        await db.progress.bulkPut(dump.progress ?? []);
        await db.days.bulkPut(dump.days ?? []);
        await db.settings.bulkPut(dump.settings ?? []);
      });
      setMsg(`Restored ${dump.courses?.length ?? 0} courses.`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <div className="card stack">
      <h2>Settings</h2>
      <div className="row">
        <label className="field" style={{ width: 200 }}>
          Daily goal (points)
          <select className="input" value={today?.goal ?? 300} onChange={(e) => setSetting('dailyGoal', Number(e.target.value))}>
            {[100, 300, 600, 1000, 1500].map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row">
        <button className="btn" onClick={exportBackup}>
          <Download /> Back up progress
        </button>
        <button className="btn" onClick={() => file.current?.click()}>
          <Upload /> Restore backup
        </button>
        <input ref={file} type="file" accept=".json" hidden onChange={(e) => e.target.files?.[0] && importBackup(e.target.files[0])} />
      </div>
      <p className="faint" style={{ margin: 0 }}>
        Everything is stored in this browser, and on the sync server if sync is on. A backup file has your courses and progress, but not imported
        audio or images.
      </p>
      {msg && <div className="faint">{msg}</div>}
    </div>
  );
}
