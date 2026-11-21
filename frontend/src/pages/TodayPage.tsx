import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { decryptEntry, type EntryPlaintext } from '../crypto';
import { useSession } from '../session';
import { currentStreak, currentWeek, localIso } from '../activity';
import { clearDraft, loadDraft, setDraftUser, type Draft } from '../drafts';
import { RATINGS } from '../mood';
import { timeOfDayGreeting } from '../prompts';
import { Alert, errorMessage, usePageTitle } from '../components/ui';
import { Editor, isEditable, toEntry, type Entry } from '../components/Editor';

const WEEK_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const longDay = new Intl.DateTimeFormat(undefined, { weekday: 'long' });

/**
 * Where the app opens: today's page. Loads the last two weeks of entries (enough for today's entry and
 * the week strip) and the year's dates (for the streak), then hands today's entry to the editor.
 */
export function TodayPage() {
  usePageTitle('Today');
  const { dataKey, me } = useSession();
  const [recent, setRecent] = useState<Entry[] | null>(null);
  const [written, setWritten] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  // The editor mounts once the draft check is done, so it starts from the right text.
  const [ready, setReady] = useState(false);
  const [editorKey, setEditorKey] = useState(0);

  const load = useCallback(async () => {
    const res = await api.listEntries(0, 14);
    const entries = await Promise.all(
      res.items.map(async (r) => {
        let plain: EntryPlaintext | null = null;
        try {
          plain = await decryptEntry(dataKey!, r.id, r.ciphertext, r.iv);
        } catch {
          /* unreadable: shown as such, never trusted */
        }
        return toEntry(r, plain);
      }),
    );
    setRecent(entries);
    api.entryActivity().then((a) => setWritten(new Set(a.days)), () => undefined);
    return entries;
  }, [dataKey]);

  useEffect(() => {
    if (!dataKey || !me) return;
    let cancelled = false;
    load()
      .then(async (entries) => {
        if (cancelled) return;
        // Reopen unsaved writing left by a reload or closed tab, if it can still be saved today.
        setDraftUser(me.id);
        const d = await loadDraft(dataKey, me.id);
        const target = d?.entryId ? entries.find((e) => e.id === d.entryId) : undefined;
        if (d && (d.day !== localIso(new Date()) || (d.entryId && (!target || !isEditable(target) || !target.plain)))) clearDraft(me.id);
        else if (d && !cancelled) setDraft(d);
        if (!cancelled) setReady(true);
      })
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [dataKey, me, load]);

  const todayIso = localIso(new Date());
  const todays = recent?.find((e) => e.entryDate === todayIso) ?? null;

  const onSaved = (saved: Entry) => {
    setRecent((prev) => [saved, ...(prev ?? []).filter((e) => e.id !== saved.id)]);
    setWritten((prev) => new Set(prev).add(saved.entryDate));
  };
  // Today's entry was written elsewhere or the day just ended: reload and start the editor afresh.
  const onStale = async () => {
    await load();
    setDraft(null);
    setEditorKey((k) => k + 1);
  };

  const week = currentWeek(new Date());
  const byDay = new Map((recent ?? []).map((e) => [e.entryDate, e]));
  const streak = currentStreak(written, new Date());

  return (
    <div className="today-wrap">
      <section className="week" aria-label="This week">
        <div className="week-hello">
          <strong>
            {timeOfDayGreeting(new Date())}
            {me ? `, ${me.username}` : ''}
          </strong>
          <span className="muted">
            {streak > 1 ? `${streak}-day streak · ` : ''}
            {todays ? "today's entry is saved" : "you haven't written today yet"}
          </span>
        </div>
        <ol className="week-days" aria-label="Mood this week">
          {week.map((d, i) => {
            const e = byDay.get(d);
            const rating = e?.plain?.rating ?? null;
            const state = d > todayIso ? 'future' : rating ? `r${rating}` : e ? 'unrated' : 'none';
            const name = longDay.format(new Date(`${d}T12:00:00`));
            const what = d > todayIso ? 'not yet' : rating ? RATINGS[rating - 1].label : e ? 'written, no rating' : 'no entry';
            return (
              <li key={d} className={d === todayIso ? 'is-today' : undefined}>
                <span aria-hidden>{WEEK_LETTERS[i]}</span>
                <i className={state} aria-label={`${name}${d === todayIso ? ' (today)' : ''}: ${what}`} role="img" />
              </li>
            );
          })}
        </ol>
      </section>

      {me && !me.hasRecovery && (
        <div className="recovery-nudge" role="note">
          <span>
            <strong>No recovery code yet.</strong> If you forget your password, your entries can't be recovered.
          </span>
          <Link to="/settings#recovery">Set one up</Link>
        </div>
      )}

      <Alert>{error}</Alert>
      {!ready && !error && <p className="muted">Decrypting…</p>}
      {ready && todays && todays.plain === null && (
        <Alert>Today's entry could not be decrypted. It may have been modified on the server, so it is not shown.</Alert>
      )}
      {ready && !(todays && todays.plain === null) && (
        <Editor key={editorKey} entry={todays} draft={draft} onSaved={onSaved} onStale={onStale} />
      )}
    </div>
  );
}
