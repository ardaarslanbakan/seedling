import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, streakFrom, todayKey, type Item, type Level, type Progress } from './db';
import { isDue } from './srs';

export function useRoute(): string[] {
  const get = () => window.location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);
  const [parts, setParts] = useState(get);
  useEffect(() => {
    const on = () => {
      setParts(get());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return parts;
}

export function query(name: string): string | null {
  const q = window.location.hash.split('?')[1];
  return q ? new URLSearchParams(q).get(name) : null;
}

export const go = (path: string) => {
  window.location.hash = '#/' + path.replace(/^\//, '');
};

export interface Counts {
  total: number;
  planted: number;
  due: number;
  difficult: number;
  ignored: number;
  nextDue?: number;
}

export function countItems(items: Item[], progress: Map<string, Progress>, now = Date.now()): Counts {
  const c: Counts = { total: 0, planted: 0, due: 0, difficult: 0, ignored: 0 };
  for (const it of items) {
    const p = progress.get(it.id);
    if (p?.ignored) {
      c.ignored++;
      continue;
    }
    c.total++;
    if (p?.planted) {
      c.planted++;
      if (isDue(p, now)) c.due++;
      else if (c.nextDue === undefined || p.due < c.nextDue) c.nextDue = p.due;
      if (p.difficult) c.difficult++;
    }
  }
  return c;
}

export interface CourseData {
  levels: Level[];
  items: Item[];
  progress: Map<string, Progress>;
}

export function useCourseData(courseId: string | undefined): CourseData | undefined {
  return useLiveQuery(async () => {
    if (!courseId) return undefined;
    const [levels, items, progress] = await Promise.all([
      db.levels.where('courseId').equals(courseId).sortBy('order'),
      db.items.where('courseId').equals(courseId).sortBy('order'),
      db.progress.where('courseId').equals(courseId).toArray(),
    ]);
    return { levels, items, progress: new Map(progress.map((p) => [p.itemId, p])) };
  }, [courseId]);
}

export function useToday() {
  return useLiveQuery(async () => {
    const days = await db.days.toArray();
    const today = days.find((d) => d.date === todayKey());
    const goal = ((await db.settings.get('dailyGoal'))?.value as number) ?? 300;
    return { streak: streakFrom(days), points: today?.points ?? 0, goal };
  }, []);
}

/** Re-render every minute so "due" counts stay fresh. */
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
