import { api } from './api';
import { decryptEntry, type EntryPlaintext } from './crypto';

/** An entry decrypted in the browser. `plain` is null when it could not be decrypted (tampered). */
export interface DecryptedEntry {
  id: string;
  entryDate: string; // yyyy-MM-dd
  plain: EntryPlaintext | null;
}

const PAGE_SIZE = 100; // the API maximum

/**
 * Fetches and decrypts the user's entries, newest day first. With `since` (yyyy-MM-dd) it stops once it
 * reaches older days, so a year of entries costs at most a few requests. The server cannot do any of
 * this filtering by content: everything it holds is ciphertext.
 */
export async function loadEntries(dataKey: CryptoKey, since?: string): Promise<DecryptedEntry[]> {
  const out: DecryptedEntry[] = [];
  for (let page = 0; ; page++) {
    const res = await api.listEntries(page, PAGE_SIZE);
    const wanted = since ? res.items.filter((e) => e.entryDate >= since) : res.items;
    out.push(
      ...(await Promise.all(
        wanted.map(async (e) => {
          let plain: EntryPlaintext | null = null;
          try {
            plain = await decryptEntry(dataKey, e.id, e.ciphertext, e.iv);
          } catch {
            /* unreadable: kept, so callers can say so */
          }
          return { id: e.id, entryDate: e.entryDate, plain };
        }),
      )),
    );
    const oldest = res.items.at(-1)?.entryDate;
    if (page + 1 >= res.totalPages || !oldest || (since && oldest < since)) return out;
  }
}
