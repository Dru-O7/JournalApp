import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../session';
import { loadEntries, type DecryptedEntry } from '../entries';
import { computeInsights, lastDays } from '../insights';
import { RATINGS } from '../mood';
import { localIso } from '../activity';
import { Alert, errorMessage, usePageTitle } from '../components/ui';
import { FeelingBars, MoodLineChart, MoodTable, RatingColumns, WeekdayDots } from '../components/Charts';
import { ActivityHeatmap } from '../components/ActivityHeatmap';

const RANGES = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: 'Year' },
];

/**
 * Charts of your ratings and feelings. Entries are decrypted here, in the browser; the server only
 * ever returns ciphertext, so it cannot compute any of this.
 */
export function InsightsPage() {
  usePageTitle('Insights');
  const { dataKey } = useSession();
  const [range, setRange] = useState(30);
  const [entries, setEntries] = useState<DecryptedEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const todayKey = localIso(new Date());

  // One fetch covers every range, so switching ranges is instant.
  useEffect(() => {
    if (!dataKey) return;
    let cancelled = false;
    loadEntries(dataKey, lastDays(new Date(), 365)[0])
      .then((e) => !cancelled && setEntries(e))
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [dataKey, todayKey]);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- todayKey moves the range after midnight
  const data = useMemo(() => (entries ? computeInsights(entries, lastDays(new Date(), range)) : null), [entries, range, todayKey]);

  return (
    <>
      <div className="insights-head">
        <h1>Insights</h1>
        <div className="hm-views" role="group" aria-label="Time range">
          {RANGES.map((r) => (
            <button key={r.days} type="button" aria-pressed={range === r.days} onClick={() => setRange(r.days)}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small">Worked out on this device from your decrypted entries. Nothing here is sent to the server.</p>
      <Alert>{error}</Alert>
      {!data && !error && <div className="card muted">Decrypting your entries…</div>}
      {data && (
        <>
          <div className="tiles">
            <div className="card tile">
              <span className="tile-label">Average rating</span>
              <span className="tile-value">{data.average === null ? '–' : data.average.toFixed(1)}</span>
              <span className="tile-note">
                {data.average === null ? 'No rated days yet' : `${RATINGS[Math.round(data.average) - 1].label} · over ${data.ratings.length} rated ${data.ratings.length === 1 ? 'day' : 'days'}`}
              </span>
            </div>
            <div className="card tile">
              <span className="tile-label">Days written</span>
              <span className="tile-value">{data.daysWritten}</span>
              <span className="tile-note">of the last {range} days</span>
            </div>
            <div className="card tile">
              <span className="tile-label">Most frequent feeling</span>
              <span className="tile-value">{data.feelings[0]?.name ?? '–'}</span>
              <span className="tile-note">
                {data.feelings[0] ? `${data.feelings[0].count} ${data.feelings[0].count === 1 ? 'day' : 'days'}` : 'No feelings picked yet'}
              </span>
            </div>
          </div>

          {data.ratings.length === 0 ? (
            <div className="card empty">
              <p>No rated days in this range yet.</p>
              <p className="small">
                Give today a rating under "How was your day?" on the <Link to="/">journal page</Link>, and your charts will start here.
              </p>
            </div>
          ) : (
            <>
              <section className="card chart-card">
                <h2>Mood over time</h2>
                <MoodLineChart data={data} />
                <MoodTable data={data} />
              </section>
              <div className="grid-2">
                <section className="card chart-card">
                  <h2>How your days went</h2>
                  <RatingColumns distribution={data.distribution} />
                </section>
                <section className="card chart-card">
                  <h2>By day of the week</h2>
                  <WeekdayDots byWeekday={data.byWeekday} />
                </section>
              </div>
            </>
          )}
          <ActivityHeatmap refreshKey={0} />
          {data.feelings.length > 0 && (
            <section className="card chart-card">
              <h2>Feelings</h2>
              <p className="muted small">How many days you picked each one, and the average rating on those days.</p>
              <FeelingBars feelings={data.feelings} />
            </section>
          )}
        </>
      )}
    </>
  );
}
