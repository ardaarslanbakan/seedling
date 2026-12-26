import { useState } from 'react';
import { db, newCourse, uid } from '../db';
import { go } from '../hooks';
import { LANGS } from '../audio';
import { Page } from './Layout';
import { Back } from './icons';

export default function NewCourse() {
  const [name, setName] = useState('');
  const [wordLabel, setWordLabel] = useState('');
  const [defLabel, setDefLabel] = useState('English');
  const [lang, setLang] = useState('');

  const create = async () => {
    const course = newCourse({ name: name.trim(), wordLabel: wordLabel.trim() || 'Word', defLabel: defLabel.trim() || 'Meaning', wordLang: lang });
    await db.transaction('rw', [db.courses, db.levels], async () => {
      await db.courses.put(course);
      await db.levels.put({ id: uid(), courseId: course.id, name: 'Level 1', order: 0 });
    });
    go(`c/${course.id}/edit`);
  };

  return (
    <Page
      nav={
        <a className="btn ghost small" href="#/">
          <Back /> Courses
        </a>
      }
    >
      <form
        className="card stack"
        style={{ maxWidth: 560 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create();
        }}
      >
        <h1>New course</h1>
        <label className="field">
          Course name
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Spanish 1: First 500 words" />
        </label>
        <div className="map-grid">
          <label className="field">
            Language you're learning
            <input className="input" value={wordLabel} onChange={(e) => setWordLabel(e.target.value)} placeholder="Spanish" />
          </label>
          <label className="field">
            Language you know
            <input className="input" value={defLabel} onChange={(e) => setDefLabel(e.target.value)} />
          </label>
        </div>
        <label className="field">
          Read words aloud in
          <select className="input" value={lang} onChange={(e) => setLang(e.target.value)}>
            {LANGS.map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
          <span className="faint" style={{ fontWeight: 600 }}>
            Uses your device's built-in voices. Imported audio always wins.
          </span>
        </label>
        <div className="row">
          <button className="btn primary big" disabled={!name.trim()}>
            Create and add words
          </button>
        </div>
      </form>
    </Page>
  );
}
