import { useMemo, useState } from 'react';
import type { MouseEvent } from 'react';
import type { YieldWeek } from '../../../hooks/useYield';
import { H, PAD, PLOT_H, dayTs, timeTicks, useChartWidth } from './chartKit';
import type { StackedPoint } from './tvlFormat';
import { formatDayShort, formatUsd, gridValues as gridFor, niceMax } from './tvlFormat';
import type { YieldSeries } from './yieldFormat';
import { formatWeek, stackWeeks } from './yieldFormat';

interface Props {
  weeks: YieldWeek[];
  /** Series in stacking order, bottom first. */
  series: YieldSeries[];
  /** Accessible name; defaults to the weekly chart's. */
  ariaLabel?: string;
  /** Tooltip label for the top of the stack. */
  totalLabel?: string;
}

/** Fill opacity of a settled week's bands, and of the still-accruing last segment. */
const FILL_OPACITY = 0.55;
const PROVISIONAL_FILL_OPACITY = 0.25;

/**
 * Hand-rolled SVG stacked area of weekly gross yield per strategy; the top edge is the weekly
 * total. Same look as the History TVL chart. When the last week is provisional, the segment
 * leading to it is drawn faded with a dashed edge. Hover shows the nearest week.
 */
export default function YieldChart({
  weeks,
  series,
  ariaLabel = 'Weekly gross yield by strategy, all time',
  totalLabel = 'Total',
}: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const { ref: wrapRef, width: W } = useChartWidth();
  const PLOT_W = W - PAD.left - PAD.right;

  const model = useMemo(() => {
    const stacked = stackWeeks(
      weeks,
      series.map((s) => s.key),
    );
    const dates = stacked.map((s) => s.date);
    const t0 = dayTs(dates[0] ?? '1970-01-01');
    const t1 = dayTs(dates[dates.length - 1] ?? '1970-01-01');
    const span = Math.max(1, t1 - t0);
    const yMax = niceMax(Math.max(0, ...stacked.map((s) => s.total)) * 1.05);
    const x = (date: string) => PAD.left + ((dayTs(date) - t0) / span) * PLOT_W;
    const y = (v: number) => PAD.top + PLOT_H - (v / yMax) * PLOT_H;
    return { stacked, dates, yMax, x, y };
  }, [weeks, series, PLOT_W]);

  const { stacked, dates, yMax, x, y } = model;
  if (dates.length < 2) return null;

  const provisional = weeks[weeks.length - 1]?.provisional === true;
  // Settled weeks draw normally; the last segment, into a provisional week, is drawn separately.
  const settled = provisional ? stacked.slice(0, -1) : stacked;
  const accruing = provisional ? stacked.slice(-2) : [];

  const layers = (points: StackedPoint[]) =>
    points.length < 2
      ? []
      : series.map((s, ci) => {
          const top = points.map((p) => `${x(p.date)},${y(p.tops[ci])}`);
          const bottom = points
            .slice()
            .reverse()
            .map((p) => `${x(p.date)},${y(ci === 0 ? 0 : p.tops[ci - 1])}`);
          return { key: s.key, color: s.color, d: `M${top.join('L')}L${bottom.join('L')}Z`, line: `M${top.join('L')}` };
        });

  const gridValues = gridFor(yMax);
  const xTicks = timeTicks(dates[0], dates[dates.length - 1], Math.max(2, Math.floor(PLOT_W / 80)));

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
        aria-label={ariaLabel}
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
        {layers(settled).map((a) => (
          <g key={a.key}>
            <path d={a.d} fill={a.color} fillOpacity={FILL_OPACITY} />
            <path d={a.line} fill="none" stroke={a.color} strokeWidth={1.5} />
          </g>
        ))}
        {accruing.length === 2 && (
          <g data-testid="yield-provisional">
            {layers(accruing).map((a) => (
              <g key={a.key}>
                <path d={a.d} fill={a.color} fillOpacity={PROVISIONAL_FILL_OPACITY} />
                <path d={a.line} fill="none" stroke={a.color} strokeWidth={1.5} strokeDasharray="4 4" />
              </g>
            ))}
          </g>
        )}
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
          <div className="mb-1 font-semibold text-foreground">
            {formatWeek(dates[h], h === dates.length - 1 && provisional)}
          </div>
          {series.map((s, ci) =>
            stacked[h].values[ci] > 0 ? (
              <div key={s.key} className="flex items-center justify-between gap-3 text-muted-foreground">
                <span className="flex items-center gap-1.5 whitespace-nowrap">
                  <span className="inline-block h-2 w-2 rounded-sm" style={{ background: s.color }} />
                  {s.label}
                </span>
                <span className="tabular-nums text-foreground">{formatUsd(stacked[h].values[ci])}</span>
              </div>
            ) : null,
          )}
          <div className="mt-1 flex justify-between border-t border-border pt-1 font-semibold text-foreground">
            <span>{totalLabel}</span>
            <span className="tabular-nums">{formatUsd(stacked[h].total)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
