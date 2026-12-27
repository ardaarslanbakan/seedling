import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Item, type Progress } from '../db';
import { go, useCourseData, useNow } from '../hooks';
import { formatDue, isDue } from '../srs';
import { plantKind, plantStage } from '../games';
import { canPlay, playItem } from '../audio';
import { Page } from './Layout';
import { Back, Drop, Speaker } from './icons';

const KINDS = 5;

/** Drawn here for Seedling: five kinds of plant, each in five sizes. The foot of the stem is at 20,52. */
function PlantArt({ kind, stage }: { kind: number; stage: number }) {
  const h = [0, 9, 16, 23, 30, 35][stage];
  const top = 52 - h;
  const leaf = (y: number, dir: 1 | -1, size: number) => (
    <path key={`${y}${dir}`} d={`M20 ${y}c${dir * size * 0.3} ${-size * 0.7} ${dir * size} ${-size * 0.8} ${dir * size * 1.2} ${-size * 0.5}c${-dir * size * 0.1} ${size * 0.6} ${-dir * size * 0.7} ${size * 0.8} ${-dir * size * 1.2} ${size * 0.5}z`} fill="var(--plant)" />
  );
  const petals = (n: number, r: number, size: number) =>
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      return <circle key={i} cx={20 + Math.cos(a) * r} cy={top + Math.sin(a) * r} r={size} />;
    });
  const big = stage === 5;
  return (
    <>
      <path d={`M20 52V${top}`} stroke="var(--plant-stem)" strokeWidth={stage > 3 ? 2.6 : 2} strokeLinecap="round" fill="none" />
      {stage === 1 && [leaf(top + 2, 1, 6), leaf(top + 2, -1, 6)]}
      {stage >= 2 && [leaf(47, 1, 8), leaf(45, -1, 8)]}
      {stage >= 3 && [leaf(39, 1, 9), leaf(37, -1, 9)]}
      {stage >= 4 && leaf(30, 1, 7)}
      {stage === 3 && <ellipse cx="20" cy={top} rx="3" ry="4" fill={`var(--bloom-${kind})`} />}
      {stage >= 4 && (
        <g fill={`var(--bloom-${kind})`}>
          {kind === 0 && <g>{petals(big ? 7 : 5, big ? 6.5 : 4.5, big ? 3.6 : 2.8)}</g>}
          {kind === 1 && <path d={big ? `M10 ${top - 9}l5 5 5-7 5 7 5-5v9a10 9 0 0 1-20 0z` : `M13 ${top - 6}l4 3 3-5 3 5 4-3v6a7 6 0 0 1-14 0z`} />}
          {kind === 2 && [0, 1, 2, 3].slice(0, big ? 4 : 3).map((i) => <g key={i}><circle cx={16 + (i % 2)} cy={top + i * 5} r={3.4 - i * 0.2} /><circle cx={24 - (i % 2)} cy={top + 2 + i * 5} r={3.2 - i * 0.2} /></g>)}
          {kind === 3 && <g><circle cx="20" cy={top} r={big ? 10 : 7} opacity=".45" /><g>{petals(big ? 11 : 8, big ? 7.5 : 5, 1.6)}</g></g>}
          {kind === 4 && <path d={big ? `M20 ${top - 4}c-13-6-13 11-9 13 3 2 5-3 9-3s6 5 9 3c4-2 4-19-9-13z` : `M20 ${top - 3}c-9-4-9 8-6 9 2 1 3-2 6-2s4 3 6 2c3-1 3-13-6-9z`} />}
          {kind !== 2 && kind !== 3 && <circle cx="20" cy={top} r={big ? 3.4 : 2.4} fill="var(--bloom-eye)" />}
        </g>
      )}
    </>
  );
}

export default function Garden({ courseId }: { courseId: string }) {
  const course = useLiveQuery(() => db.courses.get(courseId), [courseId]);
  const data = useCourseData(courseId);
  const now = useNow();
  const [open, setOpen] = useState<string | null>(null);

  const beds = useMemo(() => {
    if (!data) return [];
    const planted = data.items.filter((i) => data.progress.get(i.id)?.planted && !data.progress.get(i.id)?.ignored);
    const byLevel = new Map<string, Item[]>();
    for (const i of planted) byLevel.set(i.levelId, [...(byLevel.get(i.levelId) ?? []), i]);
    return data.levels.filter((l) => byLevel.has(l.id)).map((l) => ({ level: l, items: byLevel.get(l.id)! }));
  }, [data]);

  if (!course || !data) return <Page>{null}</Page>;
  const all = beds.flatMap((b) => b.items);
  const prog = (i: Item) => data.progress.get(i.id) as Progress;
  const thirsty = all.filter((i) => isDue(prog(i), now)).length;
  const blooming = all.filter((i) => plantStage(prog(i).step) === 5).length;
  const sel = all.find((i) => i.id === open);

  return (
    <Page
      nav={
        <a className="btn ghost small" href={`#/c/${courseId}/games`}>
          <Back /> <span>{course.name}</span>
        </a>
      }
    >
      <div className="stack">
        <div className="row">
          <div style={{ flex: 1, minWidth: 200 }}>
            <h1>Your garden</h1>
            <div className="muted">
              {all.length} {all.length === 1 ? 'plant' : 'plants'}, {blooming} in full bloom
            </div>
          </div>
          <button className="btn water" disabled={!thirsty} onClick={() => go(`s/review/${courseId}`)}>
            <Drop /> {thirsty ? `Water ${thirsty} thirsty` : 'All watered'}
          </button>
        </div>
        {!all.length && <div className="card empty muted">Learn a word and it will sprout here.</div>}
        {beds.map(({ level, items }) => (
          <section key={level.id} className="bed" style={{ containIntrinsicSize: `auto ${90 + Math.ceil(items.length / 8) * 64}px` }}>
            <h3>{level.name}</h3>
            <div className="plants">
              {items.map((i) => {
                const p = prog(i);
                const dry = isDue(p, now);
                return (
                  <button
                    key={i.id}
                    className={`plant ${dry ? 'dry' : ''} ${open === i.id ? 'open' : ''}`}
                    aria-label={`${i.word}, ${i.definition}${dry ? ', needs a review' : ''}`}
                    onClick={() => setOpen(open === i.id ? null : i.id)}
                  >
                    <svg viewBox="0 0 40 54" aria-hidden="true">
                      <PlantArt kind={plantKind(i.id, KINDS)} stage={plantStage(p.step)} />
                    </svg>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
        {all.length > 0 && (
          <p className="faint">Plants grow each time you review a word on time. When a review is due they droop until you water them, and a mistake makes a plant start small again.</p>
        )}
      </div>
      {sel && (
        <div className="plant-info card" role="status">
          {canPlay(course, sel) && (
            <button className="btn ghost small" aria-label="Play" onClick={() => playItem(course, sel)}>
              <Speaker />
            </button>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <b lang={course.wordLang || undefined}>{sel.word}</b>
            <div className="muted">{sel.definition}</div>
          </div>
          <span className={`badge ${isDue(prog(sel), now) ? 'water' : 'leaf'}`}>{isDue(prog(sel), now) ? 'Thirsty' : `Review in ${formatDue(prog(sel).due, now)}`}</span>
        </div>
      )}
    </Page>
  );
}
