/** Pure calculations for the Insights page (kept separate so they can be unit-tested). */
import { localIso } from './activity';
import type { DecryptedEntry } from './entries';
import { FEELINGS, type Rating } from './mood';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export interface Insights {
  /** Every calendar day in the range, oldest first. */
  days: string[];
  /** The rating given on each rated day. */
  ratings: { date: string; rating: Rating }[];
  /** Mean of the ratings in the 7 days ending on each day; null when that window has none. */
  rolling: { date: string; value: number | null }[];
  /** Count of days per rating, index 0 = Awful (1) … 4 = Great (5). */
  distribution: number[];
  /** Average rating per weekday, Monday first. */
  byWeekday: { day: string; average: number | null; count: number }[];
  /** Feelings picked at least once, most frequent first. */
  feelings: { name: string; count: number; average: number | null }[];
  daysWritten: number;
  average: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const mean = (xs: number[]) => (xs.length ? round1(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

/** The `count` days ending today, oldest first, built at local noon so DST never skips a day. */
export function lastDays(today: Date, count: number): string[] {
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) out.push(localIso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i, 12)));
  return out;
}

/** Monday = 0 … Sunday = 6. */
function weekdayIndex(isoDate: string): number {
  return (new Date(`${isoDate}T12:00:00Z`).getUTCDay() + 6) % 7;
}

export function computeInsights(entries: DecryptedEntry[], days: string[]): Insights {
  const first = days[0];
  const last = days[days.length - 1];
  const inRange = entries.filter((e) => e.plain && e.entryDate >= first && e.entryDate <= last);

  const ratingByDay = new Map<string, Rating>();
  for (const e of inRange) if (e.plain!.rating) ratingByDay.set(e.entryDate, e.plain!.rating);
  const ratings = days.filter((d) => ratingByDay.has(d)).map((date) => ({ date, rating: ratingByDay.get(date)! }));

  const rolling = days.map((date, i) => {
    const window = days.slice(Math.max(0, i - 6), i + 1).flatMap((d) => (ratingByDay.has(d) ? [ratingByDay.get(d)!] : []));
    return { date, value: mean(window) };
  });

  const distribution = [0, 0, 0, 0, 0];
  for (const { rating } of ratings) distribution[rating - 1]++;

  const perWeekday: number[][] = WEEKDAYS.map(() => []);
  for (const { date, rating } of ratings) perWeekday[weekdayIndex(date)].push(rating);
  const byWeekday = WEEKDAYS.map((day, i) => ({ day, average: mean(perWeekday[i]), count: perWeekday[i].length }));

  const feelingDays = new Map<string, number[]>();
  const feelingCount = new Map<string, number>();
  for (const e of inRange) {
    for (const f of e.plain!.feelings) {
      feelingCount.set(f, (feelingCount.get(f) ?? 0) + 1);
      if (e.plain!.rating) feelingDays.set(f, [...(feelingDays.get(f) ?? []), e.plain!.rating]);
    }
  }
  const feelings = FEELINGS.filter((f) => feelingCount.has(f))
    .map((name) => ({ name, count: feelingCount.get(name)!, average: mean(feelingDays.get(name) ?? []) }))
    .sort((a, b) => b.count - a.count || FEELINGS.indexOf(a.name) - FEELINGS.indexOf(b.name));

  return {
    days,
    ratings,
    rolling,
    distribution,
    byWeekday,
    feelings,
    daysWritten: inRange.length,
    average: mean(ratings.map((r) => r.rating)),
  };
}
