import type { YieldStrategy, YieldWeek } from '../../../hooks/useYield';
import type { StackedPoint } from './tvlFormat';
import { formatDay } from './tvlFormat';

/** Fallback copy and colour for the known strategy keys. Colours are CSS vars, like CATEGORY_META. */
export const YIELD_SERIES_META: Record<string, { label: string; color: string }> = {
  USDC: { label: 'USDC (autoUSD)', color: 'var(--pxusd-teal-300)' },
  USDe: { label: 'USDe (sUSDe)', color: 'var(--pxusd-purple-300)' },
  DOLA: { label: 'DOLA (sDOLA)', color: 'var(--pxusd-orange-400)' },
};

/**
 * Colour for a strategy key the UI does not know yet (a future strategy), so a new key in
 * `yield.json` draws as a neutral band instead of breaking the chart.
 */
export const UNKNOWN_SERIES_COLOR = 'currentColor';

export interface YieldSeries {
  key: string;
  label: string;
  color: string;
}

/**
 * The chart's series, bottom first: `keys` in order, labelled from `strategies[].label` and
 * falling back to YIELD_SERIES_META, then to the key itself.
 */
export function yieldSeries(keys: string[], strategies: YieldStrategy[]): YieldSeries[] {
  return keys.map((key) => {
    const meta = YIELD_SERIES_META[key];
    const label = strategies.find((s) => s.key === key)?.label || meta?.label || key;
    return { key, label, color: meta?.color ?? UNKNOWN_SERIES_COLOR };
  });
}

/** Cumulative per-strategy values per week, bottom-up in `keys` order. Missing keys count as 0. */
export function stackWeeks(weeks: YieldWeek[], keys: string[]): StackedPoint[] {
  return weeks.map((w) => {
    const values = keys.map((k) => {
      const n = w.usd[k];
      return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, n) : 0;
    });
    let acc = 0;
    const tops = values.map((x) => (acc += x));
    return { date: w.week, values, tops, total: acc };
  });
}

/** `Week of 30 Nov 2026`, with `· accruing (provisional)` for the current, unfinished week. */
export function formatWeek(week: string, provisional = false): string {
  return `Week of ${formatDay(week)}${provisional ? ' · accruing (provisional)' : ''}`;
}

/** Running total per strategy: week N holds everything earned up to and including week N. */
export function cumulativeWeeks(weeks: YieldWeek[], keys: string[]): YieldWeek[] {
  const acc: Record<string, number> = Object.fromEntries(keys.map((k) => [k, 0]));
  return weeks.map((w) => {
    for (const k of keys) {
      const n = w.usd[k];
      if (typeof n === 'number' && Number.isFinite(n)) acc[k] += Math.max(0, n);
    }
    return { ...w, usd: { ...acc }, total: keys.reduce((sum, k) => sum + acc[k], 0) };
  });
}

export interface YieldSummary {
  /** Everything earned across the listed weeks, including the week still accruing. */
  total: number;
  /** Monday of the first listed week. */
  since: string;
  /** The most recent finished week, or null when only the current one is listed. */
  lastFull: YieldWeek | null;
  /** The finished week before `lastFull`, for the week-on-week change. */
  previousFull: YieldWeek | null;
  /** Total earned per strategy key. */
  byKey: Record<string, number>;
}

/** Headline figures for the yield card, or null when there are no weeks. */
export function summarizeYield(weeks: YieldWeek[], keys: string[]): YieldSummary | null {
  if (!weeks.length) return null;
  const last = cumulativeWeeks(weeks, keys)[weeks.length - 1];
  const full = weeks.filter((w) => !w.provisional);
  return {
    total: last.total,
    since: weeks[0].week,
    lastFull: full[full.length - 1] ?? null,
    previousFull: full[full.length - 2] ?? null,
    byKey: last.usd,
  };
}
