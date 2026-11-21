import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useBlocker } from 'react-router-dom';
import { api, ApiError, type EntryRecord } from '../api';
import { promptFor, timeOfDayGreeting } from '../prompts';
import { decryptEntry, encryptEntry, type EntryPlaintext } from '../crypto';
import { FEELING_GROUPS, FEELINGS, RATINGS, ratingLabel, type Rating } from '../mood';
import { useSession } from '../session';
import { Alert, errorMessage, LockIcon, useAction, usePageTitle } from '../components/ui';
import { ActivityHeatmap } from '../components/ActivityHeatmap';
import { localIso } from '../activity';
import { confirmDiscard, setUnsaved } from '../unsaved';
import { clearDraft, loadDraft, saveDraft, setDraftUser, type Draft } from '../drafts';
import { confirmDialog } from '../components/ConfirmDialog';

/**
 * A daily journal: one entry per day. Today's entry can be edited until midnight; every earlier
 * day is read-only, and entries cannot be deleted. The server enforces the same rules.
 */
interface Entry {
  id: string;
  version: number;
  entryDate: string; // yyyy-MM-dd
  locksAt: string;
  plain: EntryPlaintext | null; // null = could not be decrypted
}

const NEW = 'new';
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

function formatDay(entryDate: string): string {
  return entryDate === localIso(new Date()) ? 'Today' : dayFmt.format(new Date(`${entryDate}T12:00:00`));
}

function isEditable(e: Entry): boolean {
  return Date.now() < Date.parse(e.locksAt);
}

function toEntry(r: EntryRecord, plain: EntryPlaintext | null): Entry {
  return { id: r.id, version: r.version, entryDate: r.entryDate, locksAt: r.locksAt, plain };
}

export function JournalPage() {
  const { dataKey, me } = useSession();
  usePageTitle('Entries');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // Remount the editor only when the user opens something else, not when a new entry gets its id on save.
  const [editorKey, setEditorKey] = useState(0);
  const [activityKey, setActivityKey] = useState(0); // refetch the heatmap after writing
  // Where keyboard focus goes back to when the open entry is closed.
  const returnFocusTo = useRef<string | null>(null);
  // An unsaved draft found after a reload; handed to the editor once, then forgotten.
  const [draft, setDraft] = useState<Draft | null>(null);
  const open = async (id: string | null) => {
    if (id === selected || !(await confirmDiscard())) return;
    if (id === null) returnFocusTo.current = selected;
    setDraft(null);
    setSelected(id);
    setEditorKey((k) => k + 1);
  };
  useEffect(() => {
    if (selected !== null || returnFocusTo.current === null) return;
    const id = returnFocusTo.current;
    returnFocusTo.current = null;
    const target =
      document.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(id)}"]`) ??
      document.querySelector<HTMLElement>('[data-write-today]');
    target?.focus();
  }, [selected]);

  const decryptAll = useCallback(
    (records: EntryRecord[]) =>
      Promise.all(
        records.map(async (r): Promise<Entry> => {
          let plain: EntryPlaintext | null = null;
          try {
            plain = await decryptEntry(dataKey!, r.id, r.ciphertext, r.iv);
          } catch {
            /* tampered or foreign ciphertext: shown as unreadable, never silently trusted */
          }
          return toEntry(r, plain);
        }),
      ),
    [dataKey],
  );

  const load = useCallback(
    async (p: number) => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await api.listEntries(p);
        const decrypted = await decryptAll(res.items);
        setEntries((prev) => (p === 0 ? decrypted : [...prev, ...decrypted.filter((d) => !prev.some((x) => x.id === d.id))]));
        setPage(p);
        setHasMore(p + 1 < res.totalPages);
      } catch (e) {
        setLoadError(errorMessage(e));
      } finally {
        setLoading(false);
      }
    },
    [decryptAll],
  );

  useEffect(() => {
    load(0);
  }, [load]);

  // After the first page of entries loads, reopen any unsaved draft left by a reload or closed tab.
  const draftChecked = useRef(false);
  useEffect(() => {
    if (draftChecked.current || loading || loadError || !me || !dataKey) return;
    draftChecked.current = true;
    setDraftUser(me.id);
    loadDraft(dataKey, me.id).then((d) => {
      if (!d) return;
      const target = d.entryId ? entries.find((e) => e.id === d.entryId) : undefined;
      // A draft from a day that has ended, or for an entry that is gone or locked, can no longer be saved.
      if (d.day !== localIso(new Date()) || (d.entryId && (!target || !isEditable(target) || !target.plain))) {
        clearDraft(me.id);
        return;
      }
      setDraft(d);
      setSelected(d.entryId ?? NEW);
      setEditorKey((k) => k + 1);
    });
  }, [loading, loadError, me, dataKey, entries]);

  const todayIso = localIso(new Date());
  const todays = entries.find((e) => e.entryDate === todayIso) ?? null;
  const current = selected && selected !== NEW ? entries.find((e) => e.id === selected) ?? null : null;

  const onSaved = (saved: Entry) => {
    setEntries((prev) => [saved, ...prev.filter((e) => e.id !== saved.id)].sort((a, b) => b.entryDate.localeCompare(a.entryDate)));
    setSelected(saved.id);
    setActivityKey((k) => k + 1);
  };

  // The server says today's entry already exists (another tab or device) or the day just ended.
  const onStale = async () => {
    await load(0);
    setActivityKey((k) => k + 1);
  };

  return (
    <>
      <GreetingBanner written={loading && entries.length === 0 ? null : todays !== null} />
      {me && !me.hasRecovery && (
        <div className="recovery-nudge" role="note">
          <span>
            <strong>No recovery code yet.</strong> If you forget your password, your entries can't be recovered.
          </span>
          <Link to="/settings#recovery">Set one up</Link>
        </div>
      )}
      <div className={selected ? 'editing-mobile-hide' : undefined}>
        <ActivityHeatmap refreshKey={activityKey} />
      </div>
      <div className={`journal ${selected ? 'editing' : ''}`}>
        <aside className="card entry-list" aria-label="Entries">
          <div className="row" style={{ padding: '0.25rem 0.5rem 0.5rem' }}>
            <h2 style={{ margin: 0 }}>Days</h2>
            <span className="spacer" />
            {!loading &&
              (todays ? (
                <button className="ghost" data-write-today onClick={() => open(todays.id)}>
                  Today's entry
                </button>
              ) : (
                <button className="primary" data-write-today onClick={() => open(NEW)}>
                  Write today's entry
                </button>
              ))}
          </div>
          <Alert>{loadError}</Alert>
          {!loading && entries.length === 0 && !loadError && (
            <div className="empty">Nothing yet. One entry a day: write today's.</div>
          )}
          <ul>
            {entries.map((e) => (
              <li key={e.id}>
                <button
                  className={`entry-item ${selected === e.id ? 'selected' : ''}`}
                  data-entry-id={e.id}
                  aria-current={selected === e.id ? 'true' : undefined}
                  onClick={() => open(e.id)}
                >
                  <span className="t">{e.plain ? e.plain.title || 'Untitled' : '⚠ Unreadable entry'}</span>
                  <span className="m">
                    {formatDay(e.entryDate)}
                    {!isEditable(e) && <LockIcon size={12} />}
                    {e.plain?.rating && <span className="mood">{ratingLabel(e.plain.rating)}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {loading && <div className="muted small" style={{ padding: '0.75rem' }}>Decrypting…</div>}
          {hasMore && !loading && (
            <button className="ghost full" onClick={() => load(page + 1)}>
              Load earlier days
            </button>
          )}
        </aside>

        <section>
          {selected === null && (
            <div className="card empty">
              <LockIcon size={28} />
              <p style={{ marginTop: '0.75rem' }}>{todays ? 'Pick a day to read it.' : "Pick a day to read it, or write today's entry."}</p>
              <p className="small">One entry a day. You can edit it until midnight; after that it's kept exactly as written.</p>
            </div>
          )}
          {selected !== null && current && (!isEditable(current) || current.plain === null) && (
            <ReadOnlyEntry key={editorKey} entry={current} onClose={() => open(null)} />
          )}
          {selected !== null && (selected === NEW || (current && isEditable(current) && current.plain !== null)) && (
            <Editor key={editorKey} entry={current} draft={draft} onSaved={onSaved} onStale={onStale} onClose={() => open(null)} />
          )}
        </section>
      </div>
    </>
  );
}

/** A local greeting and today's status: no network calls, nothing sent anywhere. */
function GreetingBanner({ written }: { written: boolean | null }) {
  const { me } = useSession();
  return (
    <div className="greeting">
      <h1>
        {timeOfDayGreeting(new Date())}
        {me ? `, ${me.username}` : ''}
      </h1>
      {written !== null && (
        <span className="muted">{written ? "Today's entry is written. You can edit it until midnight." : "You haven't written today yet."}</span>
      )}
    </div>
  );
}

function ReadOnlyEntry({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);
  return (
    <article className="card stack">
      <div className="row">
        <span className="lock-note">
          <LockIcon size={14} /> {formatDay(entry.entryDate)} · read-only
        </span>
        <span className="spacer" />
        <button type="button" className="ghost" onClick={onClose} aria-label="Close entry">
          ✕
        </button>
      </div>
      {entry.plain === null ? (
        <>
          <h2 className="entry-title" tabIndex={-1} ref={headingRef}>
            Unreadable entry
          </h2>
          <Alert>
            This entry could not be decrypted. It may have been modified on the server. Its contents are not shown for your safety.
          </Alert>
        </>
      ) : (
        <>
          <h2 className="entry-title" tabIndex={-1} ref={headingRef}>
            {entry.plain.title || 'Untitled'}
          </h2>
          <MoodSummary plain={entry.plain} />
          <div className="entry-read">{entry.plain.content || <span className="muted">No text.</span>}</div>
          <p className="muted small" style={{ margin: 0 }}>
            This day has ended, so its entry is kept exactly as written.
          </p>
        </>
      )}
    </article>
  );
}

/** The day rating and feelings, if any, for read-only views. */
function MoodSummary({ plain }: { plain: EntryPlaintext }) {
  if (!plain.rating && plain.feelings.length === 0) return null;
  return (
    <div className="mood-summary">
      {plain.rating && <span className="mood">{ratingLabel(plain.rating)}</span>}
      {plain.feelings.map((f) => (
        <span className="mood feeling" key={f}>
          {f}
        </span>
      ))}
    </div>
  );
}

function Editor({
  entry,
  draft,
  onSaved,
  onStale,
  onClose,
}: {
  entry: Entry | null; // null = writing today's entry
  draft: Draft | null; // unsaved writing restored after a reload
  onSaved: (e: Entry) => void;
  onStale: () => void;
  onClose: () => void;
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
  // Feelings stay folded away unless the entry already has some.
  const [feelingsOpen, setFeelingsOpen] = useState(feelings.length > 0);
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, run } = useAction();
  const titleRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLTextAreaElement>(null);

  // Opening the editor moves focus into it: the title for a new entry, the end of the text otherwise.
  useEffect(() => {
    if (!entry) return titleRef.current?.focus();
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

  // In-app navigation and day switches ask with an in-app dialog (unsaved.ts); a reload only warns if
  // the latest change has not reached the draft yet.
  useEffect(() => {
    setUnsaved(dirty);
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (stored.current !== changes.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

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
  useEffect(() => () => setUnsaved(false), []);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  // Ask once per blocked navigation, even if the blocker re-renders while the dialog is open.
  const asking = useRef(false);
  useEffect(() => {
    if (blocker.state !== 'blocked' || asking.current) return;
    asking.current = true;
    confirmDiscard().then((ok) => {
      asking.current = false;
      if (ok) blocker.proceed();
      else blocker.reset();
    });
  }, [blocker]);

  // Set when saving hit a 409: today's entry was written or changed elsewhere (another tab or device).
  const [conflict, setConflict] = useState<Entry | null>(null);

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

  /** Encrypts and stores the editor's text. `target` overwrites a specific stored version. */
  const persist = (target?: { id: string; version: number }) =>
    run(async () => {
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
        setSaved(true);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401)
          throw new Error('Not saved yet: your session ended. Sign in again, then press Save. Your text is still here.');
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

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() && !content.trim()) return setError('Write something first.');
    persist();
  };

  const takeOtherVersion = () => {
    if (!conflict) return;
    setTitle(conflict.plain?.title ?? '');
    setContent(conflict.plain?.content ?? '');
    setRating(conflict.plain?.rating ?? null);
    setFeelings(conflict.plain?.feelings ?? []);
    setRestored(null);
    onSaved(conflict); // becomes the editor's baseline, so the form is no longer dirty
    setConflict(null);
    setError(null);
  };

  return (
    <form className="card stack" onSubmit={save}>
      <div className="row">
        <span className="lock-note">
          <LockIcon size={14} /> End-to-end encrypted
        </span>
        <span className="spacer" />
        <span className="muted small">{entry ? formatDay(entry.entryDate) : 'Today'}</span>
        <button type="button" className="ghost" onClick={onClose} aria-label="Close editor">
          ✕
        </button>
      </div>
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
      {saved && !dirty && <Alert kind="ok">Saved. You can keep editing until midnight.</Alert>}
      {restored && (
        <div className="draft-note" role="status">
          <span>
            Restored your unsaved draft from{' '}
            {new Date(restored.savedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}. Save to keep it.
          </span>
          <button type="button" className="ghost" onClick={discardDraft}>
            Discard draft
          </button>
        </div>
      )}
      <input
        ref={titleRef}
        className="title-input"
        type="text"
        placeholder="Title"
        aria-label="Title"
        value={title}
        maxLength={200}
        onChange={(e) => {
          setTitle(e.target.value);
          setSaved(false);
        }}
      />
      {content === '' && (
        <p className="prompt">
          <span>
            <span className="muted">Prompt · </span>
            {prompt}
          </span>
          <button type="button" className="ghost" onClick={() => setPromptOffset((o) => o + 1)}>
            Another
          </button>
        </p>
      )}
      <textarea
        ref={contentRef}
        placeholder={prompt}
        aria-label="Entry"
        value={content}
        maxLength={100_000}
        onChange={(e) => {
          setContent(e.target.value);
          setSaved(false);
        }}
      />
      <div className="mood-panel">
        <fieldset className="mood-picker">
          <legend>
            How was your day?
            {me?.weeklyReport && <span className="muted"> · goes in your weekly email</span>}
          </legend>
          <div className="rating" role="group" aria-label="Day rating">
            {RATINGS.map(({ value, emoji, label }) => (
              <button
                type="button"
                key={value}
                aria-pressed={rating === value}
                onClick={() => {
                  setRating(rating === value ? null : value);
                  setSaved(false);
                }}
              >
                <span className="rating-emoji" aria-hidden>
                  {emoji}
                </span>
                {label}
              </button>
            ))}
          </div>
        </fieldset>
        <details className="feelings" open={feelingsOpen} onToggle={(e) => setFeelingsOpen(e.currentTarget.open)}>
          <summary>
            Feelings
            {feelings.length > 0 ? <span className="feelings-picked">{feelings.join(', ')}</span> : <span className="muted"> · optional, only you see these</span>}
          </summary>
          <div className="feeling-groups">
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
                        onClick={() => {
                          setFeelings(FEELINGS.filter((x) => (x === f ? !on : feelings.includes(x))));
                          setSaved(false);
                        }}
                      >
                        {f}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </details>
      </div>
      <div className="row">
        <button className="primary" disabled={busy || !dirty}>
          {busy ? 'Encrypting…' : 'Save'}
        </button>
        <span className="spacer" />
        <span className="muted small">Editable until midnight, then locked for good.</span>
      </div>
    </form>
  );
}
