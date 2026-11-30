import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { TvlDay } from '../../../hooks/useTvl';
import { TVL_CATEGORIES } from '../../../hooks/useTvl';
import { CATEGORY_META, earlyPoints, formatDay, formatDayShort, formatUsd, gridValues as gridFor, niceMax, stackDays } from './tvlFormat';

const H = 240;
const PAD = { top: 12, right: 12, bottom: 26, left: 52 };
const PLOT_H = H - PAD.top - PAD.bottom;

type Props =
  | { mode: 'categories'; days: TvlDay[]; earlier?: { date: string; usd: number }[] }
  | { mode: 'line'; points: { date: string; usd: number }[]; label: string };

const dayTs = (date: string) => Date.parse(`${date}T00:00:00Z`);
const DAY_MS = 86_400_000;

/** Evenly spaced date ticks: first-of-month for long ranges, whole weeks for short ones. */
function timeTicks(first: string, last: string, maxTicks: number): string[] {
  const t0 = dayTs(first);
  const t1 = dayTs(last);
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  let ticks: string[] = [];
  if (t1 - t0 > 75 * DAY_MS) {
    const d = new Date(t0);
    let m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + (d.getUTCDate() === 1 ? 0 : 1), 1)).getTime();
    while (m <= t1) {
      ticks.push(iso(m));
      const n = new Date(m);
      m = Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 1);
    }
  } else {
    for (let t = t0; t <= t1; t += 7 * DAY_MS) ticks.push(iso(t));
  }
  if (ticks.length > maxTicks) {
    const every = Math.ceil(ticks.length / maxTicks);
    ticks = ticks.filter((_, i) => i % every === 0);
  }
  return ticks;
}

/**
 * Hand-rolled SVG chart: a stacked area of the five TVL categories, or a single line (the
 * DefiLlama-comparable series). Hover shows the values for the nearest day.
 */
export default function TvlChart(props: Props) {
  const [hover, setHover] = useState<number | null>(null);
  // Draw in real pixels so the axis labels stay readable on a phone.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setW(Math.max(280, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const PLOT_W = W - PAD.left - PAD.right;

  const model = useMemo(() => {
    // In category mode, DefiLlama's earlier series extends the chart back to launch.
    const stacked =
      props.mode === 'categories'
        ? [...(props.days[0] ? earlyPoints(props.earlier ?? [], props.days[0].date) : []), ...stackDays(props.days)]
        : null;
    const dates = stacked ? stacked.map((s) => s.date) : props.mode === 'line' ? props.points.map((p) => p.date) : [];
    const firstFull = stacked?.find((s) => !s.early)?.date ?? null;
    const hasEarly = !!stacked?.some((s) => s.early);
    const totals = stacked ? stacked.map((s) => s.total) : props.mode === 'line' ? props.points.map((p) => p.usd) : [];
    const t0 = dayTs(dates[0] ?? '1970-01-01');
    const t1 = dayTs(dates[dates.length - 1] ?? '1970-01-01');
    const span = Math.max(1, t1 - t0);
    const yMax = niceMax(Math.max(0, ...totals) * 1.05);
    const x = (date: string) => PAD.left + ((dayTs(date) - t0) / span) * PLOT_W;
    const y = (v: number) => PAD.top + PLOT_H - (v / yMax) * PLOT_H;
    return { dates, stacked, totals, yMax, x, y, firstFull, hasEarly };
  }, [props, PLOT_W]);

  const { dates, stacked, totals, yMax, x, y, firstFull, hasEarly } = model;
  if (dates.length < 2) return null;

  const gridValues = gridFor(yMax);
  const xTicks = timeTicks(dates[0], dates[dates.length - 1], Math.max(2, Math.floor(PLOT_W / 80)));

  const areas = stacked
    ? TVL_CATEGORIES.map((key, ci) => {
        const top = stacked.map((s) => `${x(s.date)},${y(s.tops[ci])}`);
        // Upper layers have no data before the full breakdown starts, so their edge line only
        // starts there; otherwise every layer's line would be drawn over the deposits area.
        const lineFrom = ci === 0 ? 0 : Math.max(0, stacked.findIndex((s) => !s.early));
        const line = `M${top.slice(lineFrom).join('L')}`;
        const bottom = stacked
          .slice()
          .reverse()
          .map((s) => `${x(s.date)},${y(ci === 0 ? 0 : s.tops[ci - 1])}`);
        return { key, d: `M${top.join('L')}L${bottom.join('L')}Z`, line };
      })
    : [];
  const linePath = !stacked ? `M${dates.map((d, i) => `${x(d)},${y(totals[i])}`).join('L')}` : '';

  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0;
    for (let i = 1; i < dates.length; i++) {
      if (Math.abs(x(dates[i]) - px) < Math.abs(x(dates[best]) - px)) best = i;
    }
    setHover(best);
  };

  const h = hover !== null && hover < dates.length ? hover : null;
  const tipLeftPct = h !== null ? (x(dates[h]) / W) * 100 : 0;

  return (
    <div className="relative" ref={wrapRef}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto select-none"
        role="img"
        aria-label={props.mode === 'categories' ? 'Total value locked by category, daily' : props.label}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        {gridValues.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="currentColor" strokeOpacity={0.08} />
            <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="currentColor" fillOpacity={0.55}>
              {formatUsd(v, true)}
            </text>
          </g>
        ))}
        {xTicks.map((d) => (
          <text key={d} x={x(d)} y={H - 8} textAnchor="middle" fontSize={11} fill="currentColor" fillOpacity={0.55}>
            {formatDayShort(d)}
          </text>
        ))}
        {areas.map((a) => (
          <g key={a.key}>
            <path d={a.d} fill={CATEGORY_META[a.key].color} fillOpacity={0.55} />
            <path d={a.line} fill="none" stroke={CATEGORY_META[a.key].color} strokeWidth={1.5} />
          </g>
        ))}
        {hasEarly && firstFull && (
          <g>
            <line
              x1={x(firstFull)}
              x2={x(firstFull)}
              y1={PAD.top}
              y2={PAD.top + PLOT_H}
              stroke="currentColor"
              strokeOpacity={0.45}
              strokeDasharray="4 4"
            />
            <text
              x={x(firstFull) - 6}
              y={PAD.top + 12}
              textAnchor="end"
              fontSize={11}
              fill="currentColor"
              fillOpacity={0.7}
            >
              Full breakdown from {formatDayShort(firstFull)}
            </text>
          </g>
        )}
        {linePath && <path d={linePath} fill="none" stroke="var(--pxusd-teal-300)" strokeWidth={2} />}
        {h !== null && (
          <line
            x1={x(dates[h])}
            x2={x(dates[h])}
            y1={PAD.top}
            y2={PAD.top + PLOT_H}
            stroke="currentColor"
            strokeOpacity={0.35}
            strokeDasharray="3 3"
          />
        )}
      </svg>
      {h !== null && (
        <div
          className="pointer-events-none absolute top-2 z-10 min-w-[230px] rounded-lg border border-border bg-pxusd-teal-950 px-3 py-2 text-xs shadow-lg"
          style={{
            left: `${tipLeftPct}%`,
            transform: tipLeftPct > 60 ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)',
          }}
        >
          <div className="mb-1 font-semibold text-foreground">{formatDay(dates[h])}</div>
          {stacked && stacked[h].early ? (
            <div className="flex items-center justify-between gap-3 text-muted-foreground">
              <span className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="inline-block h-2 w-2 rounded-sm" style={{ background: CATEGORY_META.minting.color }} />
                Deposits (DefiLlama)
              </span>
              <span className="tabular-nums text-foreground">{formatUsd(stacked[h].total)}</span>
            </div>
          ) : stacked ? (
            <>
              {TVL_CATEGORIES.map((k, ci) => (
                <div key={k} className="flex items-center justify-between gap-3 text-muted-foreground">
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="inline-block h-2 w-2 rounded-sm" style={{ background: CATEGORY_META[k].color }} />
                    {CATEGORY_META[k].label}
                  </span>
                  <span className="tabular-nums text-foreground">{formatUsd(stacked[h].values[ci])}</span>
                </div>
              ))}
              <div className="mt-1 flex justify-between border-t border-border pt-1 font-semibold text-foreground">
                <span>Total</span>
                <span className="tabular-nums">{formatUsd(stacked[h].total)}</span>
              </div>
            </>
          ) : (
            <div className="flex justify-between gap-3 text-muted-foreground">
              <span>{props.mode === 'line' ? props.label : ''}</span>
              <span className="tabular-nums text-foreground">{formatUsd(totals[h])}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
