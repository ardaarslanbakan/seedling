import type { Item, Progress } from './db';

const H = 3600_000;
/** Review intervals after each successful review, Memrise-style ladder. */
export const INTERVALS = [4 * H, 12 * H, 24 * H, 3 * 24 * H, 6 * 24 * H, 12 * 24 * H, 24 * 24 * H, 48 * 24 * H, 96 * 24 * H, 180 * 24 * H];
/** Correct answers (presentation counts as one) an item needs in a learn session. */
export const LEARN_TARGET = 5;
export const DIFFICULT_AT = 2;

export function blankProgress(item: Item): Progress {
  return {
    itemId: item.id,
    courseId: item.courseId,
    levelId: item.levelId,
    planted: false,
    step: 0,
    due: 0,
    lastSeen: 0,
    correct: 0,
    wrong: 0,
    recentWrong: 0,
    difficult: false,
    ignored: false,
  };
}

export function plant(p: Progress, now = Date.now(), mistakes = 0): Progress {
  return {
    ...p,
    planted: true,
    step: 0,
    due: now + INTERVALS[0],
    lastSeen: now,
    correct: p.correct + 1,
    wrong: p.wrong + mistakes,
  };
}

export function review(p: Progress, correct: boolean, now = Date.now()): Progress {
  if (correct) {
    // Reviewing early (e.g. "review all") only advances if at least half the interval passed.
    const interval = INTERVALS[p.step] ?? INTERVALS[INTERVALS.length - 1];
    const sinceLast = now - p.lastSeen;
    const early = p.due > now && sinceLast < interval / 2;
    const step = early ? p.step : Math.min(p.step + 1, INTERVALS.length - 1);
    const recentWrong = Math.max(0, p.recentWrong - 1);
    return {
      ...p,
      step,
      due: early ? p.due : now + INTERVALS[step],
      lastSeen: now,
      correct: p.correct + 1,
      recentWrong,
      difficult: p.difficult && recentWrong > 0,
    };
  }
  const recentWrong = p.recentWrong + 1;
  return {
    ...p,
    step: 0,
    due: now + INTERVALS[0],
    lastSeen: now,
    wrong: p.wrong + 1,
    recentWrong,
    difficult: p.difficult || recentWrong >= DIFFICULT_AT,
  };
}

/** Practice that doesn't touch the schedule (difficult words, speed review). */
export function practice(p: Progress, correct: boolean, now = Date.now()): Progress {
  if (correct) {
    const recentWrong = Math.max(0, p.recentWrong - 1);
    return { ...p, lastSeen: now, correct: p.correct + 1, recentWrong, difficult: p.difficult && recentWrong > 0 };
  }
  const recentWrong = p.recentWrong + 1;
  return { ...p, lastSeen: now, wrong: p.wrong + 1, recentWrong, difficult: p.difficult || recentWrong >= DIFFICULT_AT };
}

export function isDue(p: Progress | undefined, now = Date.now()) {
  return !!p && p.planted && !p.ignored && p.due <= now;
}

export function formatDue(due: number, now = Date.now()): string {
  const d = due - now;
  if (d <= 0) return 'now';
  const m = Math.round(d / 60000);
  if (m < 60) return `${m} min`;
  const h = Math.round(d / H);
  if (h < 36) return `${h} h`;
  const days = Math.round(d / (24 * H));
  return `${days} days`;
}
