/** Pure helpers for the writing-activity heatmap (kept separate so they can be unit-tested). */

import type { Rating } from './mood';

export const WEEKS = 53;

export interface Cell {
  date: string; // yyyy-MM-dd, local time
  written: boolean;
  /** The day's mood rating, when known (decrypted in the browser for the mood view). */
  rating: Rating | null;
  future: boolean;
}

export interface Grid {
  /** Columns of 7 days, Sunday first; the last column contains today. */
  weeks: Cell[][];
  /** Month labels and the week (column) they start at. */
  months: { week: number; label: string }[];
}

export function localIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function buildGrid(written: Set<string>, today: Date, ratings: Map<string, Rating> = new Map(), weeks = WEEKS): Grid {
  // Dates are built from y/m/d at noon so daylight-saving shifts never skip or repeat a day.
  const y = today.getFullYear();
  const m = today.getMonth();
  const firstDay = today.getDate() - today.getDay() - (weeks - 1) * 7;
  const todayIso = localIso(today);
  const monthFmt = new Intl.DateTimeFormat(undefined, { month: 'short' });

  const cols: Cell[][] = [];
  const months: Grid['months'] = [];
  let prevMonth = -1;
  for (let w = 0; w < weeks; w++) {
    const col: Cell[] = [];
    for (let d = 0; d < 7; d++) {
      const iso = localIso(new Date(y, m, firstDay + w * 7 + d, 12));
      col.push({ date: iso, written: written.has(iso), rating: ratings.get(iso) ?? null, future: iso > todayIso });
    }
    const sunday = new Date(y, m, firstDay + w * 7, 12);
    if (sunday.getMonth() !== prevMonth) {
      months.push({ week: w, label: monthFmt.format(sunday) });
      prevMonth = sunday.getMonth();
    }
    cols.push(col);
  }
  // A partial first month would collide with the next label.
  if (months.length > 1 && months[1].week - months[0].week < 3) months.shift();
  return { weeks: cols, months };
}

export interface Summary {
  daysWritten: number;
  /** Consecutive days with an entry, ending today (or yesterday, if today has none yet). */
  streak: number;
}

export function summarize(grid: Grid): Summary {
  const days = grid.weeks.flat().filter((c) => !c.future);
  const daysWritten = days.filter((c) => c.written).length;
  let i = days.length - 1;
  if (i >= 0 && !days[i].written) i--; // today isn't over yet
  let streak = 0;
  while (i >= 0 && days[i].written) {
    streak++;
    i--;
  }
  return { daysWritten, streak };
}

export interface MoodSummary {
  ratedDays: number;
  /** Mean rating to one decimal place, or null if no day in the grid is rated. */
  average: number | null;
}

export function summarizeMood(grid: Grid): MoodSummary {
  const ratings = grid.weeks.flat().flatMap((c) => (c.future || c.rating === null ? [] : [c.rating]));
  if (ratings.length === 0) return { ratedDays: 0, average: null };
  const mean = ratings.reduce((a, b) => a + b, 0) / ratings.length;
  return { ratedDays: ratings.length, average: Math.round(mean * 10) / 10 };
}

/** The seven days of the week containing `today`, Monday first. */
export function currentWeek(today: Date): string[] {
  const offset = (today.getDay() + 6) % 7; // days since Monday
  return Array.from({ length: 7 }, (_, i) => localIso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset + i, 12)));
}

/** Consecutive days written, ending today (or yesterday, while today is still open). */
export function currentStreak(written: Set<string>, today: Date): number {
  const day = (back: number) => localIso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - back, 12));
  let back = written.has(day(0)) ? 0 : 1;
  let streak = 0;
  while (written.has(day(back))) {
    streak++;
    back++;
  }
  return streak;
}
