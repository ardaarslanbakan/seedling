import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Item, type Progress } from '../db';
import { countItems, go, useCourseData, useNow } from '../hooks';
import { blankProgress, formatDue, isDue } from '../srs';
import { playItem, canPlay } from '../audio';
import { Page } from './Layout';
import { Alert, Back, Drop, Plant, Speaker } from './icons';

export default function LevelView({ courseId, levelId }: { courseId: string; levelId: string }) {
  const course = useLiveQuery(() => db.courses.get(courseId), [courseId]);
  const data = useCourseData(courseId);
  const now = useNow();
  if (!course || !data) return <Page>{null}</Page>;

  const idx = data.levels.findIndex((l) => l.id === levelId);
  const level = data.levels[idx];
  if (!level)
    return (
      <Page>
        <div className="card empty">
          <h2>Level not found</h2>
          <a className="btn" href={`#/c/${courseId}`}>
            Back to course
          </a>
        </div>
      </Page>
    );
  const items = data.items.filter((i) => i.levelId === levelId);
  const c = countItems(items, data.progress, now);
  const prev = data.levels[idx - 1];
  const next = data.levels[idx + 1];

  const toggleIgnore = async (item: Item, p?: Progress) => {
    const base = p ?? blankProgress(item);
    await db.progress.put({ ...base, ignored: !base.ignored });
  };
  const toggleDifficult = async (item: Item, p?: Progress) => {
    if (!p?.planted) return;
    await db.progress.put({ ...p, difficult: !p.difficult, recentWrong: p.difficult ? 0 : Math.max(p.recentWrong, 2) });
  };

  return (
    <Page
      nav={
        <a className="btn ghost small" href={`#/c/${courseId}`}>
          <Back /> <span>{course.name}</span>
        </a>
      }
    >
      <div className="stack">
        <div className="card stack">
          <div className="faint">Level {idx + 1}</div>
          <h1>{level.name}</h1>
          <div className="bar">
            <span className="planted" style={{ width: `${c.total ? (c.planted / c.total) * 100 : 0}%` }} />
          </div>
          <div className="row">
            <button className="btn primary" disabled={c.planted >= c.total} onClick={() => go(`s/learn/${courseId}/${levelId}`)}>
              <Plant stage={2} /> Learn this level
            </button>
            <button className="btn water" disabled={!c.planted} onClick={() => go(`s/review/${courseId}/${levelId}`)}>
              <Drop /> {c.due ? `Review ${c.due} due` : 'Review level'}
            </button>
            <div className="spacer" />
            {prev && (
              <a className="btn small ghost" href={`#/c/${courseId}/l/${prev.id}`}>
                ← Level {idx}
              </a>
            )}
            {next && (
              <a className="btn small ghost" href={`#/c/${courseId}/l/${next.id}`}>
                Level {idx + 2} →
              </a>
            )}
          </div>
        </div>

        <div className="card scroll-x">
          <table className="item-table">
            <thead>
              <tr>
                <th>{course.wordLabel}</th>
                <th>{course.defLabel}</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const p = data.progress.get(it.id);
                return (
                  <tr key={it.id} style={{ opacity: p?.ignored ? 0.45 : 1 }}>
                    <td className="w">
                      <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                        {canPlay(course, it) && (
                          <button className="btn ghost small" aria-label="Play" onClick={() => playItem(course, it)}>
                            <Speaker />
                          </button>
                        )}
                        {it.word}
                      </div>
                    </td>
                    <td>
                      {it.definition}
                      {it.extra && <div className="faint">{it.extra}</div>}
                    </td>
                    <td>
                      <Status p={p} now={now} />
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {p?.planted && (
                        <button
                          className="btn ghost small"
                          title={p.difficult ? 'Unmark difficult' : 'Mark difficult'}
                          onClick={() => toggleDifficult(it, p)}
                          style={{ color: p.difficult ? 'var(--bad)' : 'var(--ink-3)' }}
                        >
                          <Alert />
                        </button>
                      )}
                      <button className="btn ghost small" onClick={() => toggleIgnore(it, p)} title="Ignored words are never tested">
                        {p?.ignored ? 'Unignore' : 'Ignore'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Page>
  );
}

function Status({ p, now }: { p?: Progress; now: number }) {
  if (p?.ignored) return <span className="status">Ignored</span>;
  if (!p?.planted)
    return (
      <span className="status">
        <Plant stage={0} /> New
      </span>
    );
  if (isDue(p, now))
    return (
      <span className="status" style={{ color: 'var(--water)' }}>
        <Drop /> Review now
      </span>
    );
  return (
    <span className="status">
      <Plant stage={Math.min(5, 1 + Math.floor(p.step / 2))} /> in {formatDue(p.due, now)}
    </span>
  );
}
