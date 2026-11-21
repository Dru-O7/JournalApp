import type { DecryptedEntry } from './entries';
import { ratingLabel } from './mood';

/**
 * Turns decrypted entries into a downloadable file. Everything happens in the browser; the result is
 * plain text, so the UI warns that the file itself is not encrypted.
 */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function weekday(isoDate: string): string {
  return WEEKDAYS[new Date(`${isoDate}T12:00:00Z`).getUTCDay()];
}

const oldestFirst = (entries: DecryptedEntry[]) => [...entries].sort((a, b) => a.entryDate.localeCompare(b.entryDate));

export function toMarkdown(entries: DecryptedEntry[], username: string, exportedAt: Date): string {
  const lines = [
    `# Journal of ${username}`,
    '',
    `Exported ${exportedAt.toISOString().slice(0, 10)} · ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}. This file is not encrypted.`,
  ];
  for (const e of oldestFirst(entries)) {
    lines.push('', '---', '', `## ${e.entryDate} · ${weekday(e.entryDate)}`, '');
    if (!e.plain) {
      lines.push('_This entry could not be decrypted._');
      continue;
    }
    const mood = [
      e.plain.rating ? `**Rating:** ${ratingLabel(e.plain.rating)}` : '',
      e.plain.feelings.length ? `**Feelings:** ${e.plain.feelings.join(', ')}` : '',
    ].filter(Boolean);
    if (mood.length) lines.push(mood.join(' · '), '');
    if (e.plain.title) lines.push(`### ${e.plain.title}`, '');
    lines.push(e.plain.content || '_No text._');
  }
  return lines.join('\n') + '\n';
}

export function toJson(entries: DecryptedEntry[], username: string, exportedAt: Date): string {
  return JSON.stringify(
    {
      format: 'journal-app-export',
      version: 1,
      exportedAt: exportedAt.toISOString(),
      username,
      entries: oldestFirst(entries).map((e) =>
        e.plain
          ? { date: e.entryDate, title: e.plain.title, content: e.plain.content, rating: e.plain.rating, feelings: e.plain.feelings }
          : { date: e.entryDate, unreadable: true },
      ),
    },
    null,
    2,
  );
}

export function downloadFile(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
