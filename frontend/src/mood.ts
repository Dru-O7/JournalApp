/**
 * How a day went: one overall rating plus any number of feeling words.
 *
 * The feelings follow the two axes common to mood research and trackers: pleasant vs unpleasant,
 * and high vs low energy. Both live only inside the encrypted entry; the rating alone is shared
 * with the server, and only when the user opted in to the weekly email.
 */

export type Rating = 1 | 2 | 3 | 4 | 5;

export const RATINGS: { value: Rating; emoji: string; label: string }[] = [
  { value: 1, emoji: '😣', label: 'Awful' },
  { value: 2, emoji: '😕', label: 'Bad' },
  { value: 3, emoji: '😐', label: 'Okay' },
  { value: 4, emoji: '🙂', label: 'Good' },
  { value: 5, emoji: '😄', label: 'Great' },
];

export const FEELING_GROUPS: { label: string; feelings: string[] }[] = [
  { label: 'Upbeat', feelings: ['Excited', 'Joyful', 'Proud', 'Hopeful'] },
  { label: 'At ease', feelings: ['Content', 'Relaxed', 'Grateful', 'Peaceful'] },
  { label: 'On edge', feelings: ['Anxious', 'Stressed', 'Frustrated', 'Angry'] },
  { label: 'Low', feelings: ['Sad', 'Tired', 'Lonely', 'Bored'] },
];

export const FEELINGS: string[] = FEELING_GROUPS.flatMap((g) => g.feelings);

export function isRating(v: unknown): v is Rating {
  return v === 1 || v === 2 || v === 3 || v === 4 || v === 5;
}

export function ratingLabel(r: Rating): string {
  const { emoji, label } = RATINGS[r - 1];
  return `${emoji} ${label}`;
}

/** Known feelings only, without duplicates, in display order. */
export function normaliseFeelings(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return FEELINGS.filter((f) => v.includes(f));
}
