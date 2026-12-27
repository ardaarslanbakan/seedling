import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deleteItems, uid, type Course, type Item, type Level } from '../db';
import { useCourseData } from '../hooks';
import { parseDelimited } from '../import/csv';
import { Page } from './Layout';
import { Back, Plus, Trash } from './icons';

const list = (s: string) =>
  s
    .split('|')
    .map((x) => x.trim())
    .filter(Boolean);

export default function Editor({ courseId }: { courseId: string }) {
  const course = useLiveQuery(() => db.courses.get(courseId), [courseId]);
  const data = useCourseData(courseId);
  if (!course || !data) return <Page>{null}</Page>;

  const addLevel = async () => {
    await db.levels.put({ id: uid(), courseId, name: `Level ${data.levels.length + 1}`, order: data.levels.length });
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
        <div className="row">
          <h1>Edit words</h1>
          <div className="spacer" />
          <a className="btn primary" href={`#/c/${courseId}`}>
            Done
          </a>
        </div>
        <p className="faint" style={{ margin: 0 }}>
          Changes save as you go. Separate extra accepted answers with <b>|</b>, e.g. <i>colour | color</i>.
        </p>
        {data.levels.map((l, i) => (
          <LevelEditor
            key={l.id}
            course={course}
            level={l}
            index={i}
            items={data.items.filter((it) => it.levelId === l.id)}
            nextOrder={data.items.length}
            levels={data.levels}
          />
        ))}
        <button className="btn" onClick={addLevel} style={{ alignSelf: 'flex-start' }}>
          <Plus /> Add level
        </button>
      </div>
    </Page>
  );
}

function LevelEditor({ course, level, index, items, nextOrder, levels }: { course: Course; level: Level; index: number; items: Item[]; nextOrder: number; levels: Level[] }) {
  const [word, setWord] = useState('');
  const [def, setDef] = useState('');
  const [paste, setPaste] = useState<string | null>(null);

  const add = async () => {
    if (!word.trim() || !def.trim()) return;
    await db.items.put({ id: uid(), courseId: course.id, levelId: level.id, order: nextOrder, word: word.trim(), definition: def.trim() });
    await db.courses.update(course.id, { updatedAt: Date.now() });
    setWord('');
    setDef('');
    document.getElementById(`w-${level.id}`)?.focus();
  };

  const addPasted = async () => {
    if (!paste) return;
    const t = parseDelimited(paste, '', false);
    const rows = t.rows.filter((r) => r[0]?.trim() && r[1]?.trim());
    await db.items.bulkPut(
      rows.map((r, i) => ({
        id: uid(),
        courseId: course.id,
        levelId: level.id,
        order: nextOrder + i,
        word: r[0].trim(),
        definition: r[1].trim(),
        extra: r[2]?.trim() || undefined,
      })),
    );
    setPaste(null);
  };

  const removeLevel = async () => {
    if (items.length && !confirm(`Delete "${level.name}" and its ${items.length} words?`)) return;
    await deleteItems(items.map((i) => i.id));
    await db.levels.delete(level.id);
  };

  const move = async (dir: -1 | 1) => {
    const other = levels[index + dir];
    if (!other) return;
    await db.levels.bulkPut([
      { ...level, order: other.order },
      { ...other, order: level.order },
    ]);
  };

  const upd = (id: string, patch: Partial<Item>) => db.items.update(id, patch);

  return (
    <div className="card stack">
      <div className="row">
        <span className="level-num">{index + 1}</span>
        <input className="input" style={{ flex: 1, minWidth: 160, fontWeight: 800 }} defaultValue={level.name} onBlur={(e) => db.levels.update(level.id, { name: e.target.value.trim() || level.name })} />
        <button className="btn small ghost" disabled={index === 0} onClick={() => move(-1)} aria-label="Move level up">
          ↑
        </button>
        <button className="btn small ghost" disabled={index === levels.length - 1} onClick={() => move(1)} aria-label="Move level down">
          ↓
        </button>
        <button className="btn small ghost danger" onClick={removeLevel} aria-label="Delete level">
          <Trash />
        </button>
      </div>
      <div className="scroll-x">
        <table className="item-table edit-table">
          <thead>
            <tr>
              <th>{course.wordLabel}</th>
              <th>{course.defLabel}</th>
              <th className="hide-sm">Also accept</th>
              <th className="hide-sm">Extra info</th>
              <th className="hide-sm">Mem</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.id}>
                <td>
                  <input defaultValue={it.word} onBlur={(e) => e.target.value.trim() && upd(it.id, { word: e.target.value.trim() })} />
                </td>
                <td>
                  <input defaultValue={it.definition} onBlur={(e) => e.target.value.trim() && upd(it.id, { definition: e.target.value.trim() })} />
                </td>
                <td className="hide-sm">
                  <input defaultValue={(it.alts ?? []).join(' | ')} placeholder="—" onBlur={(e) => upd(it.id, { alts: list(e.target.value) })} />
                </td>
                <td className="hide-sm">
                  <input defaultValue={it.extra} placeholder="—" onBlur={(e) => upd(it.id, { extra: e.target.value.trim() || undefined })} />
                </td>
                <td className="hide-sm">
                  <input defaultValue={it.mem} placeholder="—" onBlur={(e) => upd(it.id, { mem: e.target.value.trim() || undefined })} />
                </td>
                <td>
                  <button className="btn ghost small" aria-label="Delete word" onClick={() => deleteItems([it.id])}>
                    <Trash />
                  </button>
                </td>
              </tr>
            ))}
            <tr>
              <td>
                <input id={`w-${level.id}`} value={word} placeholder={`New ${course.wordLabel.toLowerCase()}`} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
              </td>
              <td>
                <input value={def} placeholder={course.defLabel} onChange={(e) => setDef(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
              </td>
              <td colSpan={4}>
                <button className="btn small" onClick={add} disabled={!word.trim() || !def.trim()}>
                  <Plus /> Add
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      {paste === null ? (
        <button className="btn small ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setPaste('')}>
          Paste many words…
        </button>
      ) : (
        <div className="stack">
          <textarea
            className="input"
            autoFocus
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            placeholder={`One word per line: ${course.wordLabel}, ${course.defLabel}\nhola, hello\ngracias, thank you\n\nTabs from a spreadsheet work too.`}
          />
          <div className="row">
            <button className="btn primary small" onClick={addPasted} disabled={!paste.trim()}>
              Add words
            </button>
            <button className="btn small ghost" onClick={() => setPaste(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
