import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../session';
import { loadEntries, type DecryptedEntry } from '../entries';
import { localIso } from '../activity';
import { RATINGS } from '../mood';
import { Alert, errorMessage, usePageTitle } from '../components/ui';
import { ChevronIcon } from '../components/Icons';
import { MoodSummary } from '../components/Editor';

/**
 * Past days, read like a book: one chapter per month, newest day first, with a calendar of the
 * month's moods beside it. Everything is decrypted here; today's entry is written on the Today page.
 */

const monthKey = (iso: string) => iso.slice(0, 7); // yyyy-MM
const monthName = new Intl.DateTimeFormat(undefined, { month: 'long' });
const monthYear = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const dayHead = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric' });
const firstOf = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1, 12);
const EXCERPT = 280;

function shiftMonth(key: string, by: number): string {
  const d = firstOf(key);
  return localIso(new Date(d.getFullYear(), d.getMonth() + by, 1, 12)).slice(0, 7);
}

export function JournalPage() {
  usePageTitle('Journal');
  const { dataKey } = useSession();
  const [entries, setEntries] = useState<DecryptedEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const todayIso = localIso(new Date());
  const [month, setMonth] = useState(monthKey(todayIso));
  const [open, setOpen] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!dataKey) return;
    let cancelled = false;
    loadEntries(dataKey)
      .then((e) => {
        if (cancelled) return;
        setEntries(e);
        // Start on the latest month that has writing.
        if (e.length && !e.some((x) => monthKey(x.entryDate) === monthKey(todayIso))) setMonth(monthKey(e[0].entryDate));
      })
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per unlock
  }, [dataKey]);

  const byDay = useMemo(() => new Map((entries ?? []).map((e) => [e.entryDate, e])), [entries]);
  const inMonth = (entries ?? []).filter((e) => monthKey(e.entryDate) === month);
  const earliest = entries?.length ? monthKey(entries[entries.length - 1].entryDate) : monthKey(todayIso);
  const latest = monthKey(todayIso);

  // Calendar cells: blanks before the 1st (weeks start on Sunday), then every day of the month.
  const first = firstOf(month);
  const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = [
    ...Array.from({ length: first.getDay() }, (_, i) => ({ key: `blank-${i}`, iso: null as string | null, day: 0 })),
    ...Array.from({ length: daysInMonth }, (_, i) => {
      const iso = localIso(new Date(first.getFullYear(), first.getMonth(), i + 1, 12));
      return { key: iso, iso, day: i + 1 };
    }),
  ];

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rated = inMonth.filter((e) => e.plain?.rating);
  const avg = rated.length ? rated.reduce((a, e) => a + e.plain!.rating!, 0) / rated.length : null;

  return (
    <div className="journal-wrap">
      <aside className="month-cal" aria-label={`${monthYear.format(first)} at a glance`}>
        <div className="month-nav">
          <button type="button" className="icon-button" aria-label="Previous month" disabled={month <= earliest} onClick={() => setMonth(shiftMonth(month, -1))}>
            <ChevronIcon dir="left" />
          </button>
          <span>{monthYear.format(first)}</span>
          <button type="button" className="icon-button" aria-label="Next month" disabled={month >= latest} onClick={() => setMonth(shiftMonth(month, 1))}>
            <ChevronIcon />
          </button>
        </div>
        <div className="cal-grid">
          {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
            <span key={i} className="cal-head" aria-hidden>
              {d}
            </span>
          ))}
          {cells.map((c) => {
            if (!c.iso) return <span key={c.key} aria-hidden />;
            const e = byDay.get(c.iso);
            const rating = e?.plain?.rating;
            const cls = c.iso > todayIso ? 'future' : rating ? `r${rating}` : e ? 'unrated' : 'none';
            const label = `${c.day}: ${c.iso > todayIso ? 'not yet' : rating ? RATINGS[rating - 1].label : e ? 'written, no rating' : 'no entry'}`;
            return e ? (
              <a key={c.key} href={`#day-${c.iso}`} className={`cal-day ${cls}${c.iso === todayIso ? ' is-today' : ''}`} aria-label={label} title={label} />
            ) : (
              <span key={c.key} className={`cal-day ${cls}${c.iso === todayIso ? ' is-today' : ''}`} role="img" aria-label={label} title={label} />
            );
          })}
        </div>
        <div className="cal-legend" aria-hidden>
          <span>Awful</span>
          <span className="cal-scale">
            {RATINGS.map((r) => (
              <i key={r.value} className={`r${r.value}`} />
            ))}
          </span>
          <span>Great</span>
        </div>
        <p className="muted small">
          {inMonth.length === 0
            ? 'No days written this month.'
            : `${inMonth.length} ${inMonth.length === 1 ? 'day' : 'days'} written${avg !== null ? `, averaging ${RATINGS[Math.round(avg) - 1].label.toLowerCase()}` : ''}.`}
        </p>
      </aside>

      <section className="chapter" aria-labelledby="chapter-title">
        <h1 id="chapter-title">{first.getFullYear() === new Date().getFullYear() ? monthName.format(first) : monthYear.format(first)}</h1>
        <Alert>{error}</Alert>
        {!entries && !error && <p className="muted">Decrypting your journal…</p>}
        {entries && inMonth.length === 0 && (
          <p className="muted">
            Nothing written in {monthName.format(first)}.{' '}
            {month === latest && <Link to="/">Write today's entry</Link>}
          </p>
        )}
        {inMonth.map((e, i) => {
          const isToday = e.entryDate === todayIso;
          const full = open.has(e.id);
          const text = e.plain?.content ?? '';
          const long = text.length > EXCERPT;
          return (
            <article key={e.id} id={`day-${e.entryDate}`} className="day">
              {i > 0 && <hr />}
              <div className="day-meta">
                <span>{dayHead.format(new Date(`${e.entryDate}T12:00:00`))}</span>
                {e.plain?.rating && (
                  <span className="day-mood">
                    <i className={`mood-dot r${e.plain.rating}`} aria-hidden />
                    {RATINGS[e.plain.rating - 1].label}
                  </span>
                )}
                {isToday && <span className="day-today">Today</span>}
              </div>
              {e.plain === null ? (
                <p className="muted">This entry could not be decrypted. It may have been modified on the server, so it is not shown.</p>
              ) : (
                <>
                  <h2>{e.plain.title || 'Untitled'}</h2>
                  <div className="day-text">{full || !long ? text || <span className="muted">No text.</span> : `${text.slice(0, EXCERPT).trimEnd()}…`}</div>
                  {full && <MoodSummary plain={{ ...e.plain, rating: null }} />}
                  <div className="day-actions">
                    {isToday && <Link to="/">Continue writing</Link>}
                    {long && (
                      <button type="button" className="link-button" aria-expanded={full} onClick={() => toggle(e.id)}>
                        {full ? 'Show less' : 'Read the whole day'}
                      </button>
                    )}
                    {!long && !full && e.plain.feelings.length > 0 && <span className="muted small">{e.plain.feelings.join(' · ')}</span>}
                  </div>
                </>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
