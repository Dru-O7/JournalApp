import { describe, expect, it } from 'vitest';
import type { DecryptedEntry } from './entries';
import { computeInsights, lastDays } from './insights';
import type { Rating } from './mood';

const e = (entryDate: string, rating: Rating | null, feelings: string[] = []): DecryptedEntry => ({
  id: entryDate,
  entryDate,
  plain: { title: '', content: '', rating, feelings },
});

const days = lastDays(new Date(2026, 10, 22, 15), 14); // 9 Nov (Mon) … 22 Nov 2026 (Sun)

describe('insights', () => {
  it('covers the range day by day, oldest first', () => {
    expect(days).toHaveLength(14);
    expect(days[0]).toBe('2026-11-09');
    expect(days[13]).toBe('2026-11-22');
  });

  it('summarises ratings, weekdays and feelings within the range only', () => {
    const i = computeInsights(
      [
        e('2026-11-01', 1, ['Sad']), // before the range
        e('2026-11-09', 2, ['Tired', 'Stressed']), // Monday
        e('2026-11-16', 4, ['Tired', 'Proud']), // Monday
        e('2026-11-18', 5, ['Proud']), // Wednesday
        e('2026-11-20', null, ['Tired']), // written, not rated
        { id: 'x', entryDate: '2026-11-21', plain: null }, // unreadable
      ],
      days,
    );
    expect(i.daysWritten).toBe(4);
    expect(i.average).toBe(3.7);
    expect(i.distribution).toEqual([0, 1, 0, 1, 1]);
    expect(i.byWeekday[0]).toEqual({ day: 'Mon', average: 3, count: 2 });
    expect(i.byWeekday[2]).toEqual({ day: 'Wed', average: 5, count: 1 });
    expect(i.byWeekday[1].average).toBeNull();
    expect(i.feelings).toEqual([
      { name: 'Tired', count: 3, average: 3 },
      { name: 'Proud', count: 2, average: 4.5 },
      { name: 'Stressed', count: 1, average: 2 },
    ]);
  });

  it('averages the trailing 7 days and leaves gaps where there is nothing to average', () => {
    const i = computeInsights([e('2026-11-09', 2), e('2026-11-12', 5)], days);
    expect(i.rolling[0].value).toBe(2);
    expect(i.rolling[3].value).toBe(3.5);
    expect(i.rolling[9].value).toBe(5); // 18 Nov: the 9th has left the window
    expect(i.rolling[10].value).toBeNull(); // 19 Nov: nothing in the last 7 days
  });
});
