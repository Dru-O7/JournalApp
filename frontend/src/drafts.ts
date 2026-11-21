import { decryptDraft, encryptDraft, type EntryPlaintext } from './crypto';

/**
 * The editor's unsaved writing, kept in this browser so a reload or closed tab loses nothing.
 * Stored encrypted with the user's data key, so it is as unreadable on disk as a saved entry.
 * One draft per user: only today's entry can be edited.
 */
export interface Draft {
  /** The entry being edited, or null for a new entry. */
  entryId: string | null;
  /** The entry version the draft started from, so saving it later still detects edits made elsewhere. */
  version: number | null;
  /** The day (yyyy-MM-dd) the draft belongs to; it cannot be saved once that day has ended. */
  day: string;
  savedAt: number;
  plain: EntryPlaintext;
}

interface Stored extends Omit<Draft, 'plain'> {
  ciphertext: string;
  iv: string;
}

const key = (userId: string) => `journal.draft.v1.${userId}`;

let currentUser: string | null = null;
// Bumped by every save and clear, so a slow encryption never overwrites newer state or revives a cleared draft.
let seq = 0;

/** The user whose draft clearDraft() removes by default. */
export function setDraftUser(userId: string | null) {
  currentUser = userId;
}

export async function saveDraft(dataKey: CryptoKey, userId: string, draft: Omit<Draft, 'savedAt'>): Promise<void> {
  const mine = ++seq;
  const { ciphertext, iv } = await encryptDraft(dataKey, userId, draft.plain);
  if (mine !== seq) return;
  const stored: Stored = { entryId: draft.entryId, version: draft.version, day: draft.day, savedAt: Date.now(), ciphertext, iv };
  try {
    localStorage.setItem(key(userId), JSON.stringify(stored));
  } catch {
    /* storage unavailable or full: the browser's leave-page prompt still protects the writing */
  }
}

export async function loadDraft(dataKey: CryptoKey, userId: string): Promise<Draft | null> {
  let raw: string | null;
  try {
    raw = localStorage.getItem(key(userId));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Stored;
    const plain = await decryptDraft(dataKey, userId, s.ciphertext, s.iv);
    return { entryId: s.entryId, version: s.version, day: s.day, savedAt: s.savedAt, plain };
  } catch {
    clearDraft(userId); // tampered, corrupt, or from an older format
    return null;
  }
}

export function clearDraft(userId: string | null = currentUser) {
  seq++;
  if (!userId) return;
  try {
    localStorage.removeItem(key(userId));
  } catch {
    /* nothing to clear */
  }
}
