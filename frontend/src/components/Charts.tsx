import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { RATINGS } from '../mood';
import type { Insights } from '../insights';

/**
 * Small hand-written charts for the Insights page: SVG/HTML only, no chart library.
 * Marks follow one spec: 2px lines, >=8px dots with a 2px surface ring, bars <=24px with a 4px rounded
 * end, solid hairline grid. Every value shown on hover is also on the chart or in a table view.
 */

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const shortFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const asDate = (iso: string) => new Date(`${iso}T12:00:00`);
const ratingName = (v: number) => RATINGS[Math.min(4, Math.max(0, Math.round(v) - 1))].label;

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

function Tip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return (
    <div className="chart-tip" style={{ left: x, top: y }} role="status">
      {children}
    </div>
  );
}

// ---------- mood over time: 7-day average (the story) over daily ratings (context) ----------

export function MoodLineChart({ data }: { data: Insights }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const M = { left: 52, right: 14, top: 10, bottom: 26 };
  const plotH = 200;
  const W = Math.max(width, 280);
  const n = data.days.length;
  const x = (i: number) => M.left + (n === 1 ? 0 : (i / (n - 1)) * (W - M.left - M.right));
  const y = (v: number) => M.top + ((5 - v) / 4) * plotH;
  const index = new Map(data.days.map((d, i) => [d, i]));

  // The average line breaks where a 7-day window has no ratings.
  let path = '';
  let pen = false;
  data.rolling.forEach((p, i) => {
    if (p.value === null) return void (pen = false);
    path += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`;
    pen = true;
  });
  const lastAvg = [...data.rolling].reverse().find((p) => p.value !== null);
  const ticks = [0, Math.floor((n - 1) / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i);

  const pick = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const t = (e.clientX - box.left) / box.width;
    setActive(Math.min(n - 1, Math.max(0, Math.round(t * (n - 1)))));
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setActive((a) => Math.min(n - 1, Math.max(0, (a ?? n - 1) + (e.key === 'ArrowLeft' ? -1 : 1))));
  };

  const a = active === null ? null : { day: data.days[active], avg: data.rolling[active].value, rated: data.ratings.find((r) => r.date === data.days[active]) };

  return (
    <div className="chart" ref={ref}>
      <div className="chart-legend" aria-hidden>
        <span>
          <i className="key-line" /> 7-day average
        </span>
        <span>
          <i className="key-dot" /> Daily rating
        </span>
      </div>
      <svg
        width={W}
        height={M.top + plotH + M.bottom}
        role="img"
        aria-label={`Mood over the last ${n} days. ${data.ratings.length} rated days${lastAvg ? `; latest 7-day average ${lastAvg.value!.toFixed(1)}` : ''}. Use the table below for every value.`}
      >
        {[1, 2, 3, 4, 5].map((v) => (
          <g key={v}>
            <line x1={M.left} x2={W - M.right} y1={y(v)} y2={y(v)} className="chart-grid" />
            <text x={M.left - 8} y={y(v)} className="chart-axis" textAnchor="end" dominantBaseline="middle">
              {RATINGS[v - 1].label}
            </text>
          </g>
        ))}
        {ticks.map((i) => (
          <text key={i} x={x(i)} y={M.top + plotH + 18} className="chart-axis" textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>
            {shortFmt.format(asDate(data.days[i]))}
          </text>
        ))}
        {data.ratings.map((r) => (
          <circle key={r.date} cx={x(index.get(r.date)!)} cy={y(r.rating)} r={4} className="chart-context-dot" />
        ))}
        <path d={path} className="chart-line" />
        {lastAvg && (
          <>
            <circle cx={x(index.get(lastAvg.date)!)} cy={y(lastAvg.value!)} r={4.5} className="chart-line-dot" />
          </>
        )}
        {a && <line x1={x(active!)} x2={x(active!)} y1={M.top} y2={M.top + plotH} className="chart-crosshair" />}
        {a?.avg != null && <circle cx={x(active!)} cy={y(a.avg)} r={4.5} className="chart-line-dot" />}
        <rect
          x={M.left}
          y={M.top}
          width={Math.max(0, W - M.left - M.right)}
          height={plotH}
          fill="transparent"
          tabIndex={0}
          aria-label="Move through the days with the left and right arrow keys"
          onPointerMove={pick}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive((v) => v ?? n - 1)}
          onBlur={() => setActive(null)}
          onKeyDown={keys}
        />
      </svg>
      {a && (
        <Tip x={Math.min(Math.max(x(active!), 90), W - 90)} y={M.top + 34}>
          <strong>{a.avg !== null ? a.avg.toFixed(1) : '–'}</strong> 7-day average
          <br />
          {a.rated ? `Rated ${RATINGS[a.rated.rating - 1].emoji} ${RATINGS[a.rated.rating - 1].label}` : 'Not rated'} · {dayFmt.format(asDate(a.day))}
        </Tip>
      )}
    </div>
  );
}

/** Every rated day, for readers who cannot or prefer not to read the chart. */
export function MoodTable({ data }: { data: Insights }) {
  const avg = new Map(data.rolling.map((p) => [p.date, p.value]));
  return (
    <details className="chart-table">
      <summary>View as a table</summary>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Day</th>
              <th>Rating</th>
              <th>7-day average</th>
            </tr>
          </thead>
          <tbody>
            {[...data.ratings].reverse().map((r) => (
              <tr key={r.date}>
                <td>{dayFmt.format(asDate(r.date))}</td>
                <td>
                  {RATINGS[r.rating - 1].emoji} {RATINGS[r.rating - 1].label}
                </td>
                <td className="num">{avg.get(r.date)?.toFixed(1) ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// ---------- how days went: one column per rating, on the mood scale ----------

export function RatingColumns({ distribution }: { distribution: number[] }) {
  const max = Math.max(1, ...distribution);
  const total = distribution.reduce((a, b) => a + b, 0);
  return (
    <div className="columns" role="list" aria-label="Number of days per rating">
      {RATINGS.map((r, i) => {
        const count = distribution[i];
        const label = `${r.label}: ${count} ${count === 1 ? 'day' : 'days'}${total ? ` (${Math.round((count / total) * 100)}%)` : ''}`;
        return (
          <div className="column" role="listitem" key={r.value} aria-label={label} title={label}>
            <span className="column-value">{count}</span>
            <div className="column-track">
              <div className={`column-bar r${r.value}`} style={{ height: `${(count / max) * 100}%` }} />
            </div>
            <span className="column-label">
              <span aria-hidden>{r.emoji}</span> {r.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ---------- by weekday: a dot per day on the 1-5 scale (no zero, so no bars) ----------

export function WeekdayDots({ byWeekday }: { byWeekday: Insights['byWeekday'] }) {
  const pos = (v: number) => `${((v - 1) / 4) * 100}%`;
  const rated = byWeekday.filter((d) => d.average !== null);
  const best = rated.length > 1 ? rated.reduce((a, b) => (b.average! > a.average! ? b : a)) : null;
  return (
    <div className="dots" role="list" aria-label="Average rating by weekday">
      <div className="dots-scale" aria-hidden>
        <span />
        <span className="dots-axis">
          <span style={{ left: '0%' }}>Awful</span>
          <span style={{ left: '50%' }}>Okay</span>
          <span style={{ left: '100%' }}>Great</span>
        </span>
        <span />
      </div>
      {byWeekday.map((d) => {
        const label =
          d.average === null ? `${d.day}: no rated days` : `${d.day}: average ${d.average.toFixed(1)} (${ratingName(d.average)}) over ${d.count} ${d.count === 1 ? 'day' : 'days'}`;
        return (
          <div className="dots-row" role="listitem" key={d.day} aria-label={label} title={label}>
            <span className="dots-day">{d.day}</span>
            <span className="dots-track">
              {d.average !== null && <i className={`dots-dot${best === d ? ' best' : ''}`} style={{ left: pos(d.average) }} />}
            </span>
            <span className="dots-value">{d.average === null ? '–' : d.average.toFixed(1)}</span>
          </div>
        );
      })}
    </div>
  );
}

// ---------- feelings: ranked bars of how often each was picked ----------

export function FeelingBars({ feelings }: { feelings: Insights['feelings'] }) {
  const max = Math.max(1, ...feelings.map((f) => f.count));
  return (
    <div className="bars" role="list" aria-label="Feelings by how often you picked them">
      <div className="bars-head" aria-hidden>
        <span />
        <span>Days</span>
        <span>Avg.</span>
      </div>
      {feelings.map((f) => {
        const label = `${f.name}: ${f.count} ${f.count === 1 ? 'day' : 'days'}${f.average !== null ? `, average rating ${f.average.toFixed(1)} (${ratingName(f.average)})` : ''}`;
        return (
          <div className="bars-row" role="listitem" key={f.name} aria-label={label} title={label}>
            <span className="bars-name">{f.name}</span>
            <span className="bars-track">
              <i style={{ '--w': f.count / max } as CSSProperties} />
              <span className="bars-count">{f.count}</span>
            </span>
            <span className="bars-avg">{f.average === null ? '–' : f.average.toFixed(1)}</span>
          </div>
        );
      })}
    </div>
  );
}
