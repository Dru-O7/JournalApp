import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { api } from '../api';
import { buildGrid, localIso, summarize, summarizeMood, type Cell } from '../activity';
import { decryptEntry } from '../crypto';
import { RATINGS, type Rating } from '../mood';
import { useSession } from '../session';

const WEEKDAY_LABELS: [number, string][] = [
  [1, 'Mon'],
  [3, 'Wed'],
  [5, 'Fri'],
];
const tipDate = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

type View = 'written' | 'mood';
const VIEW_KEY = 'journal.heatmapView';

function savedView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'mood' ? 'mood' : 'written';
  } catch {
    return 'written';
  }
}

/**
 * Ratings live inside the encrypted entries, so the mood view fetches the last year's entries and
 * decrypts them here. Entries come newest first; stop once a page reaches back past `since`.
 */
async function loadRatings(dataKey: CryptoKey, since: string): Promise<Map<string, Rating>> {
  const ratings = new Map<string, Rating>();
  for (let page = 0; ; page++) {
    const res = await api.listEntries(page, 100);
    await Promise.all(
      res.items
        .filter((e) => e.entryDate >= since)
        .map(async (e) => {
          try {
            const plain = await decryptEntry(dataKey, e.id, e.ciphertext, e.iv);
            if (plain.rating) ratings.set(e.entryDate, plain.rating);
          } catch {
            /* unreadable entries simply have no rating */
          }
        }),
    );
    const oldest = res.items.at(-1)?.entryDate;
    if (page + 1 >= res.totalPages || !oldest || oldest < since) return ratings;
  }
}

/**
 * GitHub-style calendar of the last year, showing either which days you wrote on (dates from the
 * server) or each day's mood rating (decrypted in the browser; the server never sees it).
 */
export function ActivityHeatmap({ refreshKey }: { refreshKey: number }) {
  const { dataKey } = useSession();
  const [days, setDays] = useState<Set<string> | null>(null);
  const [view, setView] = useState<View>(savedView);
  const [ratings, setRatings] = useState<Map<string, Rating> | null>(null);
  const [ratingsFailed, setRatingsFailed] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .entryActivity()
      .then((a) => !cancelled && setDays(new Set(a.days)))
      .catch(() => !cancelled && setDays(null));
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const todayKey = localIso(new Date());
  // eslint-disable-next-line react-hooks/exhaustive-deps -- todayKey rebuilds the grid after midnight
  const grid = useMemo(() => buildGrid(days ?? new Set(), new Date(), ratings ?? undefined), [days, ratings, todayKey]);
  const stats = useMemo(() => summarize(grid), [grid]);
  const mood = useMemo(() => summarizeMood(grid), [grid]);
  const since = grid.weeks[0][0].date;

  // Ratings are fetched only while the mood view is shown, and again after each save.
  useEffect(() => {
    if (view !== 'mood' || !dataKey) return;
    let cancelled = false;
    setRatingsFailed(false);
    loadRatings(dataKey, since)
      .then((r) => !cancelled && setRatings(r))
      .catch(() => !cancelled && setRatingsFailed(true));
    return () => {
      cancelled = true;
    };
  }, [view, dataKey, since, refreshKey]);

  const choose = (v: View) => {
    setView(v);
    setTip(null);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* the choice just isn't remembered */
    }
  };

  // Narrow screens scroll the calendar sideways; start at the most recent weeks, and stay there when
  // the container resizes (rotation, window resize, the calendar being re-shown after editing).
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollLeft = el.scrollWidth;
    const ro = new ResizeObserver(() => {
      el.scrollLeft = el.scrollWidth;
      setScrollable(el.scrollWidth > el.clientWidth + 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [days]);

  if (!days) return null;

  const show = (e: PointerEvent<HTMLDivElement>, c: Cell) => {
    const card = cardRef.current?.getBoundingClientRect();
    if (!card) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(Math.max(r.left + r.width / 2 - card.left, 90), card.width - 90);
    const when = tipDate.format(new Date(`${c.date}T12:00:00`));
    const what =
      view === 'mood' && c.rating ? `${RATINGS[c.rating - 1].emoji} ${RATINGS[c.rating - 1].label}`
        : c.written ? (view === 'mood' ? 'Written, no rating' : 'Written')
          : 'No entry';
    setTip({ x, y: r.top - card.top, text: `${what} · ${when}` });
  };

  const moodView = view === 'mood';
  const moodLoading = moodView && !ratings && !ratingsFailed;
  const summary = moodView
    ? ratingsFailed ? 'Could not load your moods'
      : moodLoading ? 'Decrypting your moods…'
        : mood.average === null ? 'No rated days in the last year yet'
          : `Average ${mood.average.toFixed(1)} of 5 over ${mood.ratedDays} rated ${mood.ratedDays === 1 ? 'day' : 'days'}`
    : stats.daysWritten === 0 ? 'No days written in the last year yet'
      : `${stats.daysWritten} ${stats.daysWritten === 1 ? 'day' : 'days'} written in the last year`;

  const cellClass = (c: Cell) => {
    if (c.future) return 'hm-cell future';
    if (!moodView) return `hm-cell${c.written ? ' on' : ''}`;
    if (c.rating) return `hm-cell r${c.rating}`;
    return `hm-cell${c.written && ratings ? ' unrated' : ''}`;
  };

  return (
    <section className="card activity" ref={cardRef} aria-label="Your year">
      <div className="activity-head">
        <h2>Your year</h2>
        <span className="muted small" aria-live="polite">{summary}</span>
        {!moodView && stats.streak > 1 && <span className="streak small">{stats.streak}-day streak</span>}
        <div className="hm-views" role="group" aria-label="Calendar shows">
          <button type="button" aria-pressed={!moodView} onClick={() => choose('written')}>
            Written
          </button>
          <button type="button" aria-pressed={moodView} onClick={() => choose('mood')}>
            Mood
          </button>
        </div>
      </div>
      {/* When the calendar is wider than the screen, the scroller is focusable so arrow keys can scroll it. */}
      <div
        className="hm-scroll"
        ref={scrollRef}
        tabIndex={scrollable ? 0 : undefined}
        role={scrollable ? 'region' : undefined}
        aria-label={scrollable ? 'Calendar, scrolls sideways' : undefined}
      >
        <div
          className={`hm${moodLoading ? ' loading' : ''}`}
          role="img"
          aria-label={
            moodView ? `Calendar of daily mood ratings. ${summary}.`
              : `Calendar of days written. ${summary}.${stats.streak > 1 ? ` Current streak: ${stats.streak} days.` : ''}`
          }
          onPointerLeave={() => setTip(null)}
        >
          {grid.months.map((mo) => (
            <span key={`${mo.week}-${mo.label}`} className="hm-month" style={{ gridColumn: mo.week + 2 }} aria-hidden>
              {mo.label}
            </span>
          ))}
          {WEEKDAY_LABELS.map(([row, label]) => (
            <span key={label} className="hm-wd" style={{ gridRow: row + 2 }} aria-hidden>
              {label}
            </span>
          ))}
          {grid.weeks.map((week, w) =>
            week.map((c, d) => (
              <div
                key={c.date}
                className={cellClass(c)}
                style={{ gridColumn: w + 2, gridRow: d + 2 }}
                onPointerEnter={c.future ? () => setTip(null) : (e) => show(e, c)}
              />
            )),
          )}
        </div>
      </div>
      {moodView ? (
        <div className="hm-legend" aria-hidden>
          <i className="unrated" />
          <span>No rating</span>
          <span className="hm-scale-end">Awful</span>
          {RATINGS.map((r) => (
            <i key={r.value} className={`r${r.value}`} title={r.label} />
          ))}
          <span>Great</span>
        </div>
      ) : (
        <div className="hm-legend" aria-hidden>
          <i />
          <span>No entry</span>
          <i className="on" />
          <span>Written</span>
        </div>
      )}
      {tip && (
        <div className="hm-tip" style={{ left: tip.x, top: tip.y }} role="status">
          {tip.text}
        </div>
      )}
    </section>
  );
}
