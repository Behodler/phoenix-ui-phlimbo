import type { TvlCategoryKey, TvlDay } from '../../../hooks/useTvl';
import { TVL_CATEGORIES } from '../../../hooks/useTvl';

/** Display copy and colour for each category, in stacking order (bottom first). */
export const CATEGORY_META: Record<TvlCategoryKey, { label: string; blurb: string; color: string }> = {
  minting: {
    label: 'Minting deposits',
    blurb: 'USDC, USDe and DOLA deposited to mint phUSD, earning yield in the Yield Funnel vaults.',
    color: 'var(--pxusd-teal-300)',
  },
  stableStaker: {
    label: 'Stable Staker',
    blurb: 'USDC, USDe and DOLA staked to earn Antimatter.',
    color: 'var(--pxusd-purple-300)',
  },
  staking: {
    label: 'Staked phUSD',
    blurb: 'phUSD in the phUSD farm, valued at its pool price.',
    color: 'var(--pxusd-orange-400)',
  },
  phoenixPools: {
    label: 'Liquidity pools',
    blurb: 'The phUSD/sUSDS and Antimatter/sUSDS pools, both sides.',
    color: 'var(--pxusd-yellow-400)',
  },
  tokenPol: {
    label: 'Protocol token liquidity',
    blurb: 'EYE, SCX and Flax liquidity bought with NFT mints and owned by the protocol.',
    color: 'var(--pxusd-pink-400)',
  },
};

const usdFull = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const usdCompact = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 1,
});

/** `$128,245` (or `$128.2K` when compact). Non-finite values render as an em dash. */
export function formatUsd(n: number, compact = false): string {
  if (!Number.isFinite(n)) return '—';
  return (compact ? usdCompact : usdFull).format(n);
}

/** `63.9%` from a 0..1 share. */
export function formatShare(share: number): string {
  if (!Number.isFinite(share)) return '—';
  return `${(share * 100).toFixed(share >= 0.995 || share === 0 ? 0 : 1)}%`;
}

/** `$0.867` for a token price. */
export function formatPrice(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '—';
  return `$${n.toFixed(3)}`;
}

/** `30 Nov 2026` from `2026-11-30`. */
export function formatDay(date: string): string {
  const t = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(t)) return date;
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** `30 Nov` from `2026-11-30`. */
export function formatDayShort(date: string): string {
  const t = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(t)) return date;
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Rounds a chart maximum up to 1, 1.5, 2, 2.5 or 5 × 10^n so the gridlines land on round numbers. */
export function niceMax(max: number): number {
  if (!(max > 0)) return 1;
  const exp = Math.floor(Math.log10(max));
  const base = 10 ** exp;
  for (const step of [1, 1.5, 2, 2.5, 5, 10]) {
    if (step * base >= max) return step * base;
  }
  return 10 * base;
}

export interface StackedPoint {
  date: string;
  /** Cumulative tops, one per category in TVL_CATEGORIES order. */
  tops: number[];
  values: number[];
  total: number;
  /** True for a point taken from DefiLlama's series, before our own snapshots start. */
  early?: boolean;
}

/**
 * Cumulative category values per day, bottom-up in TVL_CATEGORIES order. Categories in `hidden`
 * count as 0, so the visible layers restack and the axis rescales to them.
 */
export function stackDays(days: TvlDay[], hidden?: ReadonlySet<TvlCategoryKey>): StackedPoint[] {
  return days.map((d) => {
    const values = TVL_CATEGORIES.map((k) => (hidden?.has(k) ? 0 : Math.max(0, d.categories[k]?.usd ?? 0)));
    let acc = 0;
    const tops = values.map((v) => (acc += v));
    return { date: d.date, values, tops, total: acc };
  });
}

/** Percentage change between the first and last value, or null when not meaningful. */
export function changePct(first: number | undefined, last: number | undefined): number | null {
  if (first === undefined || last === undefined || !(first > 0)) return null;
  return (last - first) / first;
}

/** Gridline values from 0 to `yMax`, split into 4, 5 or 3 parts so each step is a round number. */
export function gridValues(yMax: number): number[] {
  for (const n of [4, 5, 3, 2]) {
    const step = yMax / n;
    const mantissa = step / 10 ** Math.floor(Math.log10(step));
    if ([1, 2, 2.5, 5].some((m) => Math.abs(mantissa - m) < 1e-9)) {
      return Array.from({ length: n + 1 }, (_, i) => i * step);
    }
  }
  return [0, yMax];
}

/**
 * DefiLlama's series only fills in for launch when our own history starts well after it (more
 * than this many days): once the snapshots are backfilled to early May, the short stub of
 * deposit-only points before them would read as a jump rather than history.
 */
export const EARLY_GAP_DAYS = 30;

/** True when DefiLlama's series starts more than EARLY_GAP_DAYS before our first snapshot. */
export function needsEarlyPoints(points: { date: string }[], firstDay: string | undefined): boolean {
  if (!firstDay || !points.length) return false;
  const gap = (Date.parse(`${firstDay}T00:00:00Z`) - Date.parse(`${points[0].date}T00:00:00Z`)) / 86_400_000;
  return gap > EARLY_GAP_DAYS;
}

/**
 * DefiLlama points dated before the first snapshot, as stacked points. DefiLlama counts only
 * minting deposits and Stable Staker, so the whole figure sits in the bottom (deposit) layer and
 * the other layers are zero until our own snapshots begin.
 */
export function earlyPoints(points: { date: string; usd: number }[], before: string): StackedPoint[] {
  return points
    .filter((p) => p.date < before && Number.isFinite(p.usd))
    .map((p) => {
      const v = Math.max(0, p.usd);
      return { date: p.date, values: TVL_CATEGORIES.map((_, i) => (i === 0 ? v : 0)), tops: TVL_CATEGORIES.map(() => v), total: v, early: true };
    });
}

/** History windows the visitor can pick, in days (null = everything). */
export const TVL_RANGES = [
  { value: '1M', label: '1M', days: 30 },
  { value: '3M', label: '3M', days: 91 },
  { value: '6M', label: '6M', days: 182 },
  { value: 'ALL', label: 'All', days: null },
] as const;
export type TvlRange = (typeof TVL_RANGES)[number]['value'];

/**
 * First date (`YYYY-MM-DD`) inside `range`, counted back from `last`, or null for all time.
 * Points dated on or after it are in range.
 */
export function rangeStart(range: TvlRange, last: string | undefined): string | null {
  const days = TVL_RANGES.find((r) => r.value === range)?.days ?? null;
  if (days === null || !last) return null;
  const t = Date.parse(`${last}T00:00:00Z`);
  if (!Number.isFinite(t)) return null;
  return new Date(t - days * 86_400_000).toISOString().slice(0, 10);
}

/** Points dated on or after `start` (all of them when `start` is null). */
export function inRange<T extends { date: string }>(points: T[], start: string | null): T[] {
  return start === null ? points : points.filter((p) => p.date >= start);
}

/** `+$1,234` / `−$1,234`, with a true minus sign. */
export function formatSignedUsd(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const s = formatUsd(Math.abs(n));
  return n > 0.5 ? `+${s}` : n < -0.5 ? `\u2212${s}` : s;
}

/** `+9.6%` / `−3.1%` from a fraction, or null when it is not meaningful. */
export function formatSignedPct(p: number | null): string | null {
  if (p === null || !Number.isFinite(p)) return null;
  const s = `${(Math.abs(p) * 100).toFixed(1)}%`;
  return p > 0.0005 ? `+${s}` : p < -0.0005 ? `\u2212${s}` : s;
}

/** Token amount in human units: `14,632` or `0.42` for small amounts. */
export function formatAmount(n: number): string {
  if (!Number.isFinite(n)) return '—';
  return n !== 0 && Math.abs(n) < 10
    ? n.toLocaleString('en-US', { maximumFractionDigits: 2 })
    : Math.round(n).toLocaleString('en-US');
}
