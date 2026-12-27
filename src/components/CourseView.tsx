import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deleteCourse, type Course } from '../db';
import { countItems, go, useCourseData, useNow } from '../hooks';
import { formatDue } from '../srs';
import { LANGS, loadVoices, pickVoice, speak, voicesFor } from '../audio';
import { Page } from './Layout';
import { GamesTab } from './GameView';
import { Alert, Back, Bolt, Download, Drop, Edit, Plant, Speaker, Trash, Upload } from './icons';

export default function CourseView({ courseId, tab }: { courseId: string; tab: 'levels' | 'games' | 'settings' }) {
  const course = useLiveQuery(() => db.courses.get(courseId), [courseId]);
  const data = useCourseData(courseId);
  const now = useNow();

  if (course === null || (course === undefined && data)) {
    return (
      <Page>
        <div className="card empty">
          <h2>Course not found</h2>
          <a className="btn" href="#/">
            Back home
          </a>
        </div>
      </Page>
    );
  }
  if (!course || !data) return <Page>{null}</Page>;

  const counts = countItems(data.items, data.progress, now);
  const newLeft = counts.total - counts.planted;

  return (
    <Page
      nav={
        <a className="btn ghost small" href="#/">
          <Back /> Courses
        </a>
      }
    >
      <div className="stack">
        <div className="card stack">
          <div>
            <h1>{course.name}</h1>
            {course.description && <p className="muted">{course.description}</p>}
          </div>
          <div className="row faint">
            <span>
              {counts.planted} / {counts.total} learned
            </span>
            {counts.nextDue && counts.due === 0 && <span>· next review in {formatDue(counts.nextDue, now)}</span>}
          </div>
          <div className="bar">
            <span className="planted" style={{ width: `${counts.total ? (counts.planted / counts.total) * 100 : 0}%` }} />
          </div>
          <div className="actions">
            <button className="btn primary action" disabled={!newLeft} onClick={() => go(`s/learn/${course.id}`)}>
              <span className="label">
                <Plant stage={2} width={20} height={20} style={{ verticalAlign: '-4px' }} /> Learn new words
              </span>
              <span className="sub">{newLeft ? `${newLeft} left to learn` : 'All learned'}</span>
            </button>
            <button className="btn water action" disabled={!counts.due} onClick={() => go(`s/review/${course.id}`)}>
              <span className="label">
                <Drop style={{ verticalAlign: '-3px' }} /> Review
              </span>
              <span className="sub">{counts.due ? `${counts.due} words due` : 'Nothing due'}</span>
            </button>
            <button className="btn sun action" disabled={counts.planted < 1} onClick={() => go(`s/speed/${course.id}`)}>
              <span className="label">
                <Bolt style={{ verticalAlign: '-3px' }} /> Speed review
              </span>
              <span className="sub">Beat the clock</span>
            </button>
            <button className="btn action" disabled={!counts.difficult} onClick={() => go(`s/difficult/${course.id}`)}>
              <span className="label">
                <Alert style={{ verticalAlign: '-3px', color: 'var(--bad)' }} /> Difficult words
              </span>
              <span className="sub">{counts.difficult ? `${counts.difficult} words` : 'None yet'}</span>
            </button>
          </div>
        </div>

        <div className="card">
          <div className="tabs">
            <button className={`tab ${tab === 'levels' ? 'active' : ''}`} onClick={() => go(`c/${course.id}`)}>
              Levels
            </button>
            <button className={`tab ${tab === 'games' ? 'active' : ''}`} onClick={() => go(`c/${course.id}/games`)}>
              Games
            </button>
            <button className={`tab ${tab === 'settings' ? 'active' : ''}`} onClick={() => go(`c/${course.id}/settings`)}>
              Settings
            </button>
            <div className="spacer" />
            <a className="btn small" href={`#/c/${course.id}/edit`}>
              <Edit />
              <span>
                Edit<span className="hide-sm"> words</span>
              </span>
            </a>
          </div>
          {tab === 'levels' && <Levels course={course} data={data} now={now} />}
          {tab === 'games' && <GamesTab course={course} data={data} />}
          {tab === 'settings' && <CourseSettings course={course} data={data} />}
        </div>
      </div>
    </Page>
  );
}

function Levels({ course, data, now }: { course: Course; data: NonNullable<ReturnType<typeof useCourseData>>; now: number }) {
  if (!data.levels.length)
    return (
      <div className="empty">
        <p className="muted">This course has no words yet.</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <a className="btn primary" href={`#/c/${course.id}/edit`}>
            Add words
          </a>
          <a className="btn" href={`#/import?course=${course.id}`}>
            <Upload /> Import into this course
          </a>
        </div>
      </div>
    );
  return (
    <div className="levels">
      {data.levels.map((l, i) => {
        const c = countItems(
          data.items.filter((it) => it.levelId === l.id),
          data.progress,
          now,
        );
        const done = c.total > 0 && c.planted === c.total;
        return (
          <a key={l.id} className="level-row" href={`#/c/${course.id}/l/${l.id}`}>
            <div className={`level-num ${done ? 'done' : ''}`}>{i + 1}</div>
            <div className="grow">
              <div style={{ fontWeight: 800 }}>{l.name}</div>
              <div className="faint">
                {c.planted} / {c.total} learned
                {c.due > 0 && <span style={{ color: 'var(--water)', fontWeight: 800 }}> · {c.due} to review</span>}
              </div>
              <div className="bar">
                <span className="planted" style={{ width: `${c.total ? (c.planted / c.total) * 100 : 0}%` }} />
              </div>
            </div>
          </a>
        );
      })}
    </div>
  );
}

function CourseSettings({ course, data }: { course: Course; data: NonNullable<ReturnType<typeof useCourseData>> }) {
  const save = (patch: Partial<Course>) => db.courses.update(course.id, { ...patch, updatedAt: Date.now() });

  const exportCsv = () => {
    const levelName = new Map(data.levels.map((l) => [l.id, l.name]));
    const esc = (s = '') => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const lines = [
      [course.wordLabel, course.defLabel, 'Level', 'Alternatives', 'Definition alternatives', 'Extra', 'Mem'].map(esc).join(','),
      ...data.items.map((i) =>
        [i.word, i.definition, levelName.get(i.levelId), (i.alts ?? []).join('|'), (i.defAlts ?? []).join('|'), i.extra, i.mem].map((s) => esc(s)).join(','),
      ),
    ];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' }));
    a.download = `${course.name}.csv`;
    a.click();
  };

  const resetProgress = async () => {
    if (!confirm(`Reset all progress for "${course.name}"? Your words stay, but every word goes back to unlearned.`)) return;
    await db.progress.where('courseId').equals(course.id).delete();
  };

  const remove = async () => {
    if (!confirm(`Delete "${course.name}" and all its words and progress? This can't be undone.`)) return;
    await deleteCourse(course.id);
    go('');
  };

  return (
    <div className="stack">
      <div className="map-grid">
        <label className="field">
          Course name
          <input className="input" defaultValue={course.name} onBlur={(e) => e.target.value.trim() && save({ name: e.target.value.trim() })} />
        </label>
        <label className="field">
          Learning column name
          <input className="input" defaultValue={course.wordLabel} onBlur={(e) => save({ wordLabel: e.target.value.trim() || 'Word' })} />
        </label>
        <label className="field">
          Meaning column name
          <input className="input" defaultValue={course.defLabel} onBlur={(e) => save({ defLabel: e.target.value.trim() || 'Meaning' })} />
        </label>
        <label className="field">
          Speak words in
          <select className="input" value={course.wordLang ?? ''} onChange={(e) => save({ wordLang: e.target.value, voice: '' })}>
            {LANGS.map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {course.wordLang && <VoicePicker course={course} onChange={(voice) => save({ voice })} />}
        <label className="field">
          Typing tests ask you to type
          <select className="input" value={course.typingMode} onChange={(e) => save({ typingMode: e.target.value as Course['typingMode'] })}>
            <option value="word">the {course.wordLabel.toLowerCase()}</option>
            <option value="definition">the {course.defLabel.toLowerCase()}</option>
            <option value="both">both</option>
          </select>
        </label>
        <label className="field">
          New words per session
          <select className="input" value={course.newPerSession} onChange={(e) => save({ newPerSession: Number(e.target.value) })}>
            {[3, 5, 7, 10, 15].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Reviews per session
          <select className="input" value={course.reviewPerSession} onChange={(e) => save({ reviewPerSession: Number(e.target.value) })}>
            {[10, 20, 30, 50, 100].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={course.strictAccents} onChange={(e) => save({ strictAccents: e.target.checked })} />
        Missing accents count as wrong
      </label>
      <label className="field">
        Description
        <textarea className="input" style={{ minHeight: 70 }} defaultValue={course.description} onBlur={(e) => save({ description: e.target.value.trim() })} />
      </label>
      <div className="row">
        <a className="btn" href={`#/import?course=${course.id}`}>
          <Upload /> Import more words
        </a>
        <button className="btn" onClick={exportCsv}>
          <Download /> Export CSV
        </button>
        <button className="btn danger" onClick={resetProgress}>
          Reset progress
        </button>
        <button className="btn danger" onClick={remove}>
          <Trash /> Delete course
        </button>
      </div>
    </div>
  );
}

function VoicePicker({ course, onChange }: { course: Course; onChange: (voice: string) => void }) {
  const [all, setAll] = useState<SpeechSynthesisVoice[]>([]);
  const [sample, setSample] = useState<string>();
  useEffect(() => {
    loadVoices().then(setAll);
    db.items
      .where('courseId')
      .equals(course.id)
      .first()
      .then((i) => setSample(i?.word));
  }, [course.id]);
  const voices = voicesFor(all, course.wordLang!);
  const best = pickVoice(all, course.wordLang!);
  const current = pickVoice(all, course.wordLang!, course.voice);
  if (!all.length) return null;
  return (
    <label className="field">
      Voice
      <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
        <select
          className="input"
          value={course.voice && voices.some((v) => v.name === course.voice) ? course.voice : ''}
          onChange={(e) => {
            onChange(e.target.value);
            speak(sample ?? course.name, { wordLang: course.wordLang, voice: e.target.value });
          }}
        >
          <option value="">Automatic{best ? ` (${best.name})` : ''}</option>
          {voices.map((v) => (
            <option key={v.name} value={v.name}>
              {v.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn"
          aria-label={`Hear ${current?.name ?? 'the voice'}`}
          onClick={(e) => {
            e.preventDefault();
            speak(sample ?? course.name, course);
          }}
        >
          <Speaker />
        </button>
      </div>
      {!voices.length && <span className="faint">This device has no voice for this language.</span>}
    </label>
  );
}
