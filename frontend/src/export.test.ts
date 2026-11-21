import { describe, expect, it } from 'vitest';
import type { DecryptedEntry } from './entries';
import { toJson, toMarkdown } from './export';

const at = new Date('2026-11-21T10:00:00Z');
const entries: DecryptedEntry[] = [
  { id: 'b', entryDate: '2026-11-17', plain: { title: 'Second', content: 'Later day', rating: 4, feelings: ['Proud', 'Tired'] } },
  { id: 'a', entryDate: '2026-11-16', plain: { title: '', content: 'First day', rating: null, feelings: [] } },
  { id: 'c', entryDate: '2026-11-18', plain: null },
];

describe('export', () => {
  it('writes Markdown oldest first, with mood and unreadable days marked', () => {
    const md = toMarkdown(entries, 'sam', at);
    expect(md).toContain('# Journal of sam');
    expect(md).toContain('3 entries. This file is not encrypted.');
    expect(md.indexOf('2026-11-16 · Monday')).toBeLessThan(md.indexOf('2026-11-17 · Tuesday'));
    expect(md).toContain('**Rating:** 🙂 Good · **Feelings:** Proud, Tired');
    expect(md).toContain('### Second');
    expect(md).toContain('## 2026-11-18 · Wednesday\n\n_This entry could not be decrypted._');
  });

  it('writes versioned JSON with every field', () => {
    const json = JSON.parse(toJson(entries, 'sam', at));
    expect(json).toMatchObject({ format: 'journal-app-export', version: 1, username: 'sam', exportedAt: '2026-11-21T10:00:00.000Z' });
    expect(json.entries.map((e: { date: string }) => e.date)).toEqual(['2026-11-16', '2026-11-17', '2026-11-18']);
    expect(json.entries[1]).toEqual({ date: '2026-11-17', title: 'Second', content: 'Later day', rating: 4, feelings: ['Proud', 'Tired'] });
    expect(json.entries[2]).toEqual({ date: '2026-11-18', unreadable: true });
  });
});
