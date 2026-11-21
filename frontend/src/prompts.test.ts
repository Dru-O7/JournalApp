import { describe, expect, it } from 'vitest';
import { PROMPTS, promptFor, timeOfDayGreeting } from './prompts';

describe('prompts', () => {
  it('gives one prompt per day, the same all day, and steps through the list', () => {
    const morning = new Date(2026, 10, 22, 6);
    expect(promptFor(new Date(2026, 10, 22, 23, 59))).toBe(promptFor(morning));
    expect(promptFor(new Date(2026, 10, 23, 0, 1))).toBe(promptFor(morning, 1));
    expect(promptFor(morning, PROMPTS.length)).toBe(promptFor(morning));
    expect(PROMPTS).toContain(promptFor(morning, -3));
  });

  it('greets by local time of day', () => {
    expect(timeOfDayGreeting(new Date(2026, 0, 1, 4))).toBe('Good evening');
    expect(timeOfDayGreeting(new Date(2026, 0, 1, 5))).toBe('Good morning');
    expect(timeOfDayGreeting(new Date(2026, 0, 1, 12))).toBe('Good afternoon');
    expect(timeOfDayGreeting(new Date(2026, 0, 1, 18))).toBe('Good evening');
  });
});
