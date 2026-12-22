import { useMemo, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { TvlCategoryKey, TvlDay } from '../../../hooks/useTvl';
import { TVL_CATEGORIES } from '../../../hooks/useTvl';
import type { Milestone } from './milestones';
import { MARKER_ROW_H, layoutMarkers } from './milestones';
import { H, PAD, PLOT_H, dayTs, timeTicks, useChartWidth } from './chartKit';
import { CATEGORY_META, earlyPoints, formatDay, formatDayShort, formatUsd, gridValues as gridFor, niceMax, stackDays } from './tvlFormat';

interface Selection {
  /** Date the visitor has pinned (clicked, tapped or picked with the arrow keys). */
  selected?: string | null;
  /** Called with the date of a full-breakdown point the visitor pins. */
  onSelect?: (date: string) => void;
  /** Dated events drawn as numbered markers above the plot. */
  milestones?: Milestone[];
  /** Id of the milestone whose description is open. */
  activeMilestone?: string | null;
  onMilestone?: (id: string) => void;
}

type Props = Selection &
  (
    | { mode: 'categories'; days: TvlDay[]; earlier?: { date: string; usd: number }[]; hidden?: ReadonlySet<TvlCategoryKey> }
    | { mode: 'line'; points: { date: string; usd: number }[]; label: string }
  );

/**
 * Hand-rolled SVG chart: a stacked area of the TVL categories, or a single line (the
 * DefiLlama-comparable series). Hover (or drag a finger) to read the nearest day; click or tap
 * to pin it, and the arrow keys move the pin. Hidden categories are left out of the stack.
 */
export default function TvlChart(props: Props) {
  const [hover, setHover] = useState<number | null>(null);
  // Draw in real pixels so the axis labels stay readable on a phone.
  const { ref: wrapRef, width: W } = useChartWidth();
  const PLOT_W = W - PAD.left - PAD.right;

  const model = useMemo(() => {
    // In category mode, DefiLlama's earlier series extends the chart back to launch.
    const stacked =
      props.mode === 'categories'
        ? [
            // DefiLlama's early series is deposits only, drawn in the minting layer, so it hides with it.
            ...(props.days[0] && !props.hidden?.has('minting') ? earlyPoints(props.earlier ?? [], props.days[0].date) : []),
            ...stackDays(props.days, props.hidden),
          ]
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

  const visible = (key: TvlCategoryKey) => !(props.mode === 'categories' && props.hidden?.has(key));
  const areas = stacked
    ? TVL_CATEGORIES.flatMap((key, ci) => {
        if (!visible(key)) return [];
        const top = stacked.map((s) => `${x(s.date)},${y(s.tops[ci])}`);
        // Upper layers have no data before the full breakdown starts, so their edge line only
        // starts there; otherwise every layer's line would be drawn over the deposits area.
        const lineFrom = ci === 0 ? 0 : Math.max(0, stacked.findIndex((s) => !s.early));
        const line = `M${top.slice(lineFrom).join('L')}`;
        const bottom = stacked
          .slice()
          .reverse()
          .map((s) => `${x(s.date)},${y(ci === 0 ? 0 : s.tops[ci - 1])}`);
        return [{ key, d: `M${top.join('L')}L${bottom.join('L')}Z`, line }];
      })
    : [];
  const linePath = !stacked ? `M${dates.map((d, i) => `${x(d)},${y(totals[i])}`).join('L')}` : '';

  const nearest = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0;
    for (let i = 1; i < dates.length; i++) {
      if (Math.abs(x(dates[i]) - px) < Math.abs(x(dates[best]) - px)) best = i;
    }
    return best;
  };
  // Only full-breakdown days can be pinned: an early (DefiLlama-only) point has no breakdown to show.
  const pinnable = (i: number) => !stacked?.[i]?.early;
  const onDown = (e: PointerEvent<SVGSVGElement>) => {
    const i = nearest(e);
    setHover(i);
    if (props.onSelect && pinnable(i)) props.onSelect(dates[i]);
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!props.onSelect || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    const cur = props.selected ? dates.indexOf(props.selected) : -1;
    let i = cur < 0 ? dates.length - 1 : cur + (e.key === 'ArrowLeft' ? -1 : 1);
    i = Math.max(0, Math.min(dates.length - 1, i));
    if (!pinnable(i)) return;
    setHover(i);
    props.onSelect(dates[i]);
  };
  const pinIdx = props.selected ? dates.indexOf(props.selected) : -1;
  const someHidden = props.mode === 'categories' && (props.hidden?.size ?? 0) > 0;

  const h = hover !== null && hover < dates.length ? hover : null;
  // Markers sit in their own strip above the plot; ones that would touch move up a row.
  const markers = layoutMarkers(
    (props.milestones ?? []).filter((m) => m.date >= dates[0] && m.date <= dates[dates.length - 1]),
    x,
  );
  const stripH = markers.length ? (Math.max(...markers.map((m) => m.row)) + 1) * MARKER_ROW_H : 0;
  const tipLeftPct = h !== null ? (x(dates[h]) / W) * 100 : 0;

  return (
    <div className="relative" ref={wrapRef}>
      <svg
        viewBox={`0 ${-stripH} ${W} ${H + stripH}`}
        className="w-full h-auto select-none"
        role="img"
        aria-label={props.mode === 'categories' ? 'Total value locked by category, daily' : props.label}
        style={{ touchAction: 'pan-y' }}
        tabIndex={props.onSelect ? 0 : undefined}
        onPointerMove={(e) => setHover(nearest(e))}
        onPointerDown={onDown}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKey}
        onBlur={() => setHover(null)}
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
        {markers.map(({ milestone: m, number, cx, row }) => {
          const active = m.id === props.activeMilestone;
          const cy = -row * MARKER_ROW_H - MARKER_ROW_H / 2;
          return (
            <g
              key={m.id}
              data-testid={`tvl-milestone-${m.id}`}
              style={{ cursor: 'pointer' }}
              onPointerDown={(e) => {
                e.stopPropagation(); // a marker opens its note; it must not also pin a day
                props.onMilestone?.(m.id);
              }}
            >
              <title>{`${m.title}, ${formatDay(m.date)}`}</title>
              <line
                x1={cx}
                x2={cx}
                y1={cy}
                y2={PAD.top + PLOT_H}
                stroke={active ? 'var(--pxusd-orange-400)' : 'currentColor'}
                strokeOpacity={active ? 0.9 : 0.25}
                strokeDasharray="2 3"
              />
              <circle
                cx={cx}
                cy={cy}
                r={8}
                fill={active ? 'var(--pxusd-orange-400)' : 'var(--pxusd-teal-700)'}
                stroke="var(--pxusd-orange-400)"
              />
              <text
                x={cx}
                y={cy + 3.5}
                textAnchor="middle"
                fontSize={10}
                fontWeight={700}
                fill={active ? 'var(--pxusd-teal-950)' : 'currentColor'}
              >
                {number}
              </text>
            </g>
          );
        })}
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
        {pinIdx >= 0 && (
          <g data-testid="tvl-pin">
            <line
              x1={x(dates[pinIdx])}
              x2={x(dates[pinIdx])}
              y1={PAD.top}
              y2={PAD.top + PLOT_H}
              stroke="var(--pxusd-orange-400)"
              strokeOpacity={0.9}
              strokeWidth={1.5}
            />
            <circle cx={x(dates[pinIdx])} cy={y(totals[pinIdx])} r={4} fill="var(--pxusd-orange-400)" />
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
          className="pointer-events-none absolute z-10 min-w-[230px] rounded-lg border border-border bg-pxusd-teal-950 px-3 py-2 text-xs shadow-lg"
          style={{
            top: stripH + 8,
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
              {TVL_CATEGORIES.map((k, ci) => visible(k) && (
                <div key={k} className="flex items-center justify-between gap-3 text-muted-foreground">
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="inline-block h-2 w-2 rounded-sm" style={{ background: CATEGORY_META[k].color }} />
                    {CATEGORY_META[k].label}
                  </span>
                  <span className="tabular-nums text-foreground">{formatUsd(stacked[h].values[ci])}</span>
                </div>
              ))}
              <div className="mt-1 flex justify-between border-t border-border pt-1 font-semibold text-foreground">
                <span>{someHidden ? 'Total shown' : 'Total'}</span>
                <span className="tabular-nums">{formatUsd(stacked[h].total)}</span>
              </div>
              {props.onSelect && h !== pinIdx && (
                <div className="mt-1 text-[11px] text-muted-foreground">Click or tap to see this day in full</div>
              )}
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
