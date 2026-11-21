/**
 * Writing prompts for a blank page. Built into the app: no network, nothing to track.
 * Each day has its own prompt (the same all day, on every device); "Another" steps through the list.
 */
export const PROMPTS = [
  'What surprised you today?',
  'What took most of your energy today, and was it worth it?',
  'Describe one moment from today in as much detail as you can.',
  'What are you grateful for right now?',
  'What did you learn today, about anything?',
  'Who did you talk to today, and how did it leave you feeling?',
  'What is on your mind that you have not said out loud?',
  'What would make tomorrow a good day?',
  'What did you put off today? Why?',
  'When did you feel most like yourself today?',
  'What is something small that went well?',
  'What is worrying you, and what part of it can you control?',
  'What did your body need today? Did it get it?',
  'What made you laugh or smile today?',
  'If today were a chapter, what would its title be?',
  'What are you looking forward to?',
  'What would you tell a friend who had the day you had?',
  'What decision are you weighing at the moment?',
  'What drained you today, and what recharged you?',
  'What did you notice today that you usually miss?',
  'What do you want to remember about this week?',
  'What is one thing you would do differently today?',
  'How did you take care of someone else today?',
  'How did you take care of yourself today?',
  'What is a question you keep coming back to?',
  'Where did you spend your attention today?',
  'What made today different from yesterday?',
  'What are you proud of, even if it is small?',
  'What feels unfinished right now?',
  'What is one thing you are curious about lately?',
  'What did you need to hear today?',
  'Write about a place you were in today.',
];

/** Days since a fixed epoch, from the local calendar date, so the prompt changes at local midnight. */
function dayNumber(d: Date): number {
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
}

/** Today's prompt, or the one `offset` steps after it. */
export function promptFor(date: Date, offset = 0): string {
  const n = PROMPTS.length;
  return PROMPTS[(((dayNumber(date) + offset) % n) + n) % n];
}

/** "Good morning" (5–11), "Good afternoon" (12–17), otherwise "Good evening". */
export function timeOfDayGreeting(date: Date): string {
  const h = date.getHours();
  return h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 18 ? 'Good afternoon' : 'Good evening';
}
