import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useBlocker } from 'react-router-dom';
import { api, ApiError, type EntryRecord } from '../api';
import { decryptEntry, encryptEntry, type EntryPlaintext } from '../crypto';
import { FEELING_GROUPS, FEELINGS, RATINGS, type Rating } from '../mood';
import { promptFor } from '../prompts';
import { useSession } from '../session';
import { localIso } from '../activity';
import { confirmDiscard, setUnsaved } from '../unsaved';
import { clearDraft, saveDraft, type Draft } from '../drafts';
import { confirmDialog } from './ConfirmDialog';
import { Alert, LockIcon, useAction } from './ui';
import { ChevronIcon } from './Icons';

/** An entry as the pages hold it: server metadata plus the decrypted content (null = unreadable). */
export interface Entry {
  id: string;
  version: number;
  entryDate: string; // yyyy-MM-dd
  locksAt: string;
  plain: EntryPlaintext | null;
}

export function toEntry(r: EntryRecord, plain: EntryPlaintext | null): Entry {
  return { id: r.id, version: r.version, entryDate: r.entryDate, locksAt: r.locksAt, plain };
}

export function isEditable(e: Entry): boolean {
  return Date.now() < Date.parse(e.locksAt);
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** The day rating and feelings as small tags, for read-only views. */
export function MoodSummary({ plain }: { plain: EntryPlaintext }) {
  if (!plain.rating && plain.feelings.length === 0) return null;
  return (
    <div className="mood-summary">
      {plain.rating && (
        <span className="mood-tag">
          <i className={`mood-dot r${plain.rating}`} aria-hidden />
          {RATINGS[plain.rating - 1].label}
        </span>
      )}
      {plain.feelings.map((f) => (
        <span className="mood-tag feeling" key={f}>
          {f}
        </span>
      ))}
    </div>
  );
}

/**
 * Today's page: title, text, rating and feelings. Only today's entry is ever editable, so this is the
 * one place that writes. Unsaved writing is kept as an encrypted draft (drafts.ts) and guarded against
 * navigation (unsaved.ts); a 409 shows both versions side by side.
 */
export function Editor({
  entry,
  draft,
  onSaved,
  onStale,
}: {
  entry: Entry | null; // null = today's entry is not written yet
  draft: Draft | null; // unsaved writing restored after a reload
  onSaved: (e: Entry) => void;
  onStale: () => void;
}) {
  const { dataKey, me } = useSession();
  const start = draft?.plain ?? entry?.plain;
  const [title, setTitle] = useState(start?.title ?? '');
  const [content, setContent] = useState(start?.content ?? '');
  const [rating, setRating] = useState<Rating | null>(start?.rating ?? null);
  const [feelings, setFeelings] = useState<string[]>(start?.feelings ?? []);
  // While set, the editor holds a restored draft: saving uses the version the draft started from,
  // so changes made elsewhere in the meantime are detected (409) instead of silently overwritten.
  const [restored, setRestored] = useState<Draft | null>(draft);
  // A prompt for a blank page: today's, or the next ones on "Another".
  const [promptOffset, setPromptOffset] = useState(0);
  const prompt = promptFor(new Date(), promptOffset);
  const [feelingsOpen, setFeelingsOpen] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const { busy, error, setError, run } = useAction();
  const titleRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLTextAreaElement>(null);

  // Opening the page puts the cursor where writing continues: the title for a new entry, the end of the text otherwise.
  useEffect(() => {
    if (!entry && !draft) return titleRef.current?.focus();
    const t = contentRef.current;
    if (t) {
      t.focus();
      t.setSelectionRange(t.value.length, t.value.length);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the editor is opened
  }, []);

  const dirty =
    entry === null ? title !== '' || content !== '' || rating !== null || feelings.length > 0
      : title !== (entry.plain?.title ?? '') || content !== (entry.plain?.content ?? '') || rating !== (entry.plain?.rating ?? null)
        || feelings.join() !== (entry.plain?.feelings ?? []).join();

  const baseVersion = restored?.entryId ? (restored.version ?? undefined) : entry?.version;

  // Unsaved writing is kept as an encrypted draft in this browser, so a reload or closed tab loses
  // nothing. The browser's own leave-page prompt is only needed in the moment before it is stored.
  const changes = useRef(0);
  const stored = useRef(0);
  useEffect(() => {
    if (!me || !dataKey) return;
    if (!dirty) {
      clearDraft(me.id);
      stored.current = ++changes.current;
      return;
    }
    const n = ++changes.current;
    const t = setTimeout(() => {
      saveDraft(dataKey, me.id, {
        entryId: entry?.id ?? null,
        version: baseVersion ?? null,
        day: entry?.entryDate ?? localIso(new Date()),
        plain: { title, content, rating, feelings },
      }).then(() => {
        if (n === changes.current) stored.current = n;
      });
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run on every edit
  }, [dirty, title, content, rating, feelings]);

  // In-app navigation asks with an in-app dialog (unsaved.ts); a reload only warns if the latest change
  // has not reached the draft yet.
  useEffect(() => {
    setUnsaved(dirty);
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (stored.current !== changes.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => () => setUnsaved(false), []);

  // Set when saving hit a 409: today's entry was written or changed elsewhere (another tab or device).
  const [conflict, setConflict] = useState<Entry | null>(null);

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  // Ask once per blocked navigation, even if the blocker re-renders while the dialog is open.
  const asking = useRef(false);
  useEffect(() => {
    if (blocker.state !== 'blocked' || asking.current) return;
    asking.current = true;
    (async () => {
      // Save on the way out; only if that is impossible or fails, ask whether to discard.
      const saved = !blank && !conflict && !restored && (await persist());
      const ok = saved || (await confirmDiscard());
      asking.current = false;
      if (ok) blocker.proceed();
      else blocker.reset();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the blocker only
  }, [blocker]);

  const discardDraft = async () => {
    const ok = await confirmDialog({
      title: 'Discard the restored draft?',
      message: entry ? 'Your entry goes back to how it was last saved.' : 'The unsaved writing will be deleted.',
      confirmLabel: 'Discard draft',
      cancelLabel: 'Keep it',
      danger: true,
    });
    if (!ok) return;
    setTitle(entry?.plain?.title ?? '');
    setContent(entry?.plain?.content ?? '');
    setRating(entry?.plain?.rating ?? null);
    setFeelings(entry?.plain?.feelings ?? []);
    setRestored(null);
  };


  /** Loads the version that won: the entry itself, or (for a new entry) today's entry made elsewhere. */
  const loadOtherVersion = async (): Promise<Entry | null> => {
    let rec: EntryRecord | undefined;
    if (entry) rec = await api.getEntry(entry.id);
    else rec = (await api.listEntries(0)).items.find((r) => r.entryDate === localIso(new Date()));
    if (!rec) return null;
    let plain: EntryPlaintext | null = null;
    try {
      plain = await decryptEntry(dataKey!, rec.id, rec.ciphertext, rec.iv);
    } catch {
      /* unreadable: still offer to overwrite it */
    }
    return toEntry(rec, plain);
  };

  /** Encrypts and stores the page; resolves true once saved. `target` overwrites a specific stored version. */
  const persist = async (target?: { id: string; version: number }): Promise<boolean> => {
    let ok = false;
    await run(async () => {
      const id = target?.id ?? entry?.id ?? crypto.randomUUID();
      const plain = { title: title.trim(), content, rating, feelings };
      // The entry id is bound into the ciphertext, so encrypt for the record actually being written.
      const { ciphertext, iv } = await encryptEntry(dataKey!, id, plain);
      // Only the day rating is shared with the server, and only if the user opted in to the weekly email.
      const reportRating = me?.weeklyReport ? rating : null;
      const version = target?.version ?? baseVersion;
      try {
        const rec =
          version !== undefined
            ? await api.updateEntry(id, { ciphertext, iv, reportRating, version })
            : await api.createEntry({ id, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', ciphertext, iv, reportRating });
        setConflict(null);
        setRestored(null);
        onSaved(toEntry(rec, plain));
        setSavedAt(new Date());
        ok = true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401)
          throw new Error('Not saved yet: your session ended. Sign in again, then save. Your text is still here.');
        if (err instanceof ApiError && err.status === 409) {
          const other = await loadOtherVersion();
          if (other) {
            setConflict(other);
            return;
          }
        }
        if (err instanceof ApiError && err.status === 403) {
          onStale();
          throw new Error("This day has ended, so the entry is now locked. Copy anything you'd like to keep.");
        }
        throw err;
      }
    });
    if (!ok) failedAt.current = snapshot();
    return ok;
  };

  // Autosave: shortly after typing stops. Not while nothing is written, a conflict or a restored draft
  // waits for a decision, or the last attempt failed and nothing has changed since (no retry loops).
  const blank = !title.trim() && !content.trim();
  const snapshot = () => JSON.stringify([title, content, rating, feelings]);
  const failedAt = useRef<string | null>(null);
  useEffect(() => {
    if (!dirty || blank || busy || conflict || restored || failedAt.current === snapshot()) return;
    const t = setTimeout(() => void persist(), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-armed on every edit
  }, [dirty, blank, busy, conflict, restored, title, content, rating, feelings]);

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (blank) return setError('Write something first.');
    void persist();
  };

  const takeOtherVersion = () => {
    if (!conflict) return;
    setTitle(conflict.plain?.title ?? '');
    setContent(conflict.plain?.content ?? '');
    setRating(conflict.plain?.rating ?? null);
    setFeelings(conflict.plain?.feelings ?? []);
    setRestored(null);
    onSaved(conflict); // becomes the editor's baseline, so the page is no longer dirty
    setConflict(null);
    setError(null);
  };

  const failed = !!error || !!conflict;
  const status = busy ? 'Saving…'
    : failed ? 'Not saved'
      : restored ? 'Draft not saved yet'
        : dirty ? (blank ? '' : 'Editing…')
          : savedAt ? `Saved · ${timeFmt.format(savedAt)}` : entry ? 'Saved' : '';
  const today = new Date();

  return (
    <form className="today-page" onSubmit={save} aria-label="Today's entry">
      <header className="today-date">
        <span className="today-num">{today.getDate()}</span>
        <span className="today-day">
          <span>{today.toLocaleDateString(undefined, { weekday: 'long' })}</span>
          <span className="caps">{today.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
        </span>
        <span className="spacer" />
        <span className={`save-status${failed ? ' failed' : ''}`} role="status">
          {status}
          {error && !busy && (
            <button type="button" className="link-button" onClick={() => void persist()}>
              Retry
            </button>
          )}
        </span>
      </header>

      <Alert>{error}</Alert>
      {conflict && (
        <section className="conflict" role="alert" aria-labelledby="conflict-title">
          <h3 id="conflict-title">Not saved: this entry was {entry ? 'changed' : 'already written'} in another tab or device</h3>
          <p className="small">Your text below is untouched. Here is the other version:</p>
          <div className="conflict-other">
            {conflict.plain ? (
              <>
                <strong>{conflict.plain.title || 'Untitled'}</strong>
                <MoodSummary plain={conflict.plain} />
                <div className="entry-read">{conflict.plain.content || <span className="muted">No text.</span>}</div>
              </>
            ) : (
              <span className="muted">The other version could not be decrypted.</span>
            )}
          </div>
          <div className="row">
            <button type="button" className="primary" disabled={busy} onClick={() => persist({ id: conflict.id, version: conflict.version })}>
              Save mine over it
            </button>
            <button type="button" disabled={busy || !conflict.plain} onClick={takeOtherVersion}>
              Use the other version
            </button>
          </div>
        </section>
      )}
      {restored && (
        <div className="draft-note" role="status">
          <span>Restored writing you hadn't saved, from {timeFmt.format(new Date(restored.savedAt))}.</span>
          <button type="button" className="primary" disabled={busy || blank} onClick={() => void persist()}>
            Save it
          </button>
          <button type="button" className="ghost" onClick={discardDraft}>
            Discard
          </button>
        </div>
      )}

      {content === '' && (
        <p className="today-prompt">
          {prompt}{' '}
          <button type="button" className="link-button" onClick={() => setPromptOffset((o) => o + 1)}>
            Another
          </button>
        </p>
      )}
      <input
        ref={titleRef}
        className="today-title"
        type="text"
        placeholder="Title"
        aria-label="Title"
        value={title}
        maxLength={200}
        onChange={(e) => setTitle(e.target.value)}
      />
      <textarea
        ref={contentRef}
        className="today-body"
        placeholder="Start writing…"
        aria-label="Entry"
        value={content}
        maxLength={100_000}
        onChange={(e) => setContent(e.target.value)}
      />

      <section className="today-mood" aria-labelledby="mood-heading">
        <h2 id="mood-heading">
          How was the day?{me?.weeklyReport && <span className="muted"> · goes in your weekly email</span>}
        </h2>
        <div className="rating-bar" role="group" aria-label="Day rating">
          {RATINGS.map(({ value, label }) => (
            <button type="button" key={value} aria-pressed={rating === value} onClick={() => setRating(rating === value ? null : value)}>
              <i className={`r${value}`} aria-hidden />
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="feelings-toggle"
          aria-expanded={feelingsOpen}
          aria-controls="feelings-panel"
          onClick={() => setFeelingsOpen((o) => !o)}
        >
          Feelings
          <span className={feelings.length ? 'picked' : 'muted'}>{feelings.length ? feelings.join(', ') : 'optional, only you see these'}</span>
          <ChevronIcon dir={feelingsOpen ? 'down' : 'right'} size={14} />
        </button>
        {feelingsOpen && (
          <div className="feeling-groups" id="feelings-panel">
            {FEELING_GROUPS.map((g) => (
              <div role="group" aria-labelledby={`fg-${g.label}`} key={g.label}>
                <span className="feeling-group-label" id={`fg-${g.label}`}>
                  {g.label}
                </span>
                <div className="chips">
                  {g.feelings.map((f) => {
                    const on = feelings.includes(f);
                    return (
                      <button
                        type="button"
                        key={f}
                        aria-pressed={on}
                        onClick={() => setFeelings(FEELINGS.filter((x) => (x === f ? !on : feelings.includes(x))))}
                      >
                        {f}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <footer className="today-foot">
        <span className="lock-note">
          <LockIcon size={14} /> Only you can read this · saves as you write · editable until midnight
        </span>
      </footer>
    </form>
  );
}
