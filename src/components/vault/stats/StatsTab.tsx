import { useMemo, useState } from 'react';
import SegmentedControl from '../../ui/SegmentedControl';
import { TVL_CATEGORIES, useTvl } from '../../../hooks/useTvl';
import type { TvlCategoryKey, TvlDay } from '../../../hooks/useTvl';
import ActivityCard from './ActivityCard';
import MilestoneList from './MilestoneList';
import TvlChart from './TvlChart';
import YieldEarnedCard from './YieldEarnedCard';
import { MILESTONES } from './milestones';
import type { StatsDestination } from './categoryActions';
import { CATEGORY_ACTIONS } from './categoryActions';
import type { TvlRange } from './tvlFormat';
import {
  CATEGORY_META,
  TVL_RANGES,
  changePct,
  formatAmount,
  formatDay,
  formatPrice,
  formatShare,
  formatSignedPct,
  formatSignedUsd,
  formatUsd,
  inRange,
  needsEarlyPoints,
  rangeStart,
} from './tvlFormat';

type ChartView = 'categories' | 'defillama';

/** Readable names for the pool keys in tvl.json. */
const POOL_NAMES: Record<string, string> = {
  phUSD_sUSDS: 'phUSD/sUSDS',
  Antimatter_sUSDS: 'Antimatter/sUSDS',
  phUSD_sUSDS_earlier: 'Earlier phUSD/sUSDS pool',
};

/** Change from `from` to `to`, as `+$1,234 (+9.6%)`, or null without a baseline. */
function changeText(from: number | undefined, to: number): string | null {
  if (from === undefined || (Math.abs(from) < 0.5 && Math.abs(to) < 0.5)) return null;
  const pct = formatSignedPct(changePct(from, to));
  return `${formatSignedUsd(to - from)}${pct ? ` (${pct})` : ''}`;
}

/** Tailwind colour for a signed change. */
const changeTone = (from: number | undefined, to: number) =>
  from === undefined || Math.abs(to - from) < 0.5 ? 'text-muted-foreground' : to > from ? 'text-pxusd-teal-300' : 'text-pxusd-orange-300';

/** The expanded, line-by-line detail of one category on one day. */
function CategoryDetail({ categoryKey, day }: { categoryKey: TvlCategoryKey; day: TvlDay }) {
  const c = day.categories[categoryKey];
  const tokens = Object.entries(c.tokens ?? {}).filter(([, n]) => Number.isFinite(n) && n > 0);
  const pools = Object.entries(c.pools ?? {}).filter(([, p]) => p.usd >= 1);
  if (!tokens.length && !pools.length && c.protocolOwnedUsd === undefined) {
    return <div className="text-xs text-muted-foreground">No further breakdown for this category.</div>;
  }
  return (
    <div className="flex flex-col gap-2 text-xs" data-testid={`tvl-detail-${categoryKey}`}>
      {tokens.length > 0 && (
        <table className="w-full">
          <tbody>
            {tokens.map(([sym, n]) => (
              <tr key={sym}>
                <td className="py-0.5 text-muted-foreground">{sym}</td>
                <td className="py-0.5 text-right tabular-nums text-foreground">{formatAmount(n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {pools.length > 0 && (
        <table className="w-full">
          <thead>
            <tr className="text-muted-foreground">
              <th className="py-0.5 text-left font-normal">Pool</th>
              <th className="py-0.5 text-right font-normal">Value</th>
              <th className="py-0.5 text-right font-normal">Protocol-owned</th>
            </tr>
          </thead>
          <tbody>
            {pools.map(([k, p]) => (
              <tr key={k}>
                <td className="py-0.5 text-foreground">
                  {POOL_NAMES[k] ?? k}
                  {p.tokens && (
                    <div className="text-muted-foreground">
                      {Object.entries(p.tokens)
                        .map(([sym, n]) => `${formatAmount(n)} ${sym}`)
                        .join(' + ')}
                    </div>
                  )}
                  {p.weth !== undefined && p.weth > 0 && (
                    <div className="text-muted-foreground">{formatAmount(p.weth)} WETH side</div>
                  )}
                </td>
                <td className="py-0.5 text-right align-top tabular-nums text-foreground">{formatUsd(p.usd)}</td>
                <td className="py-0.5 text-right align-top tabular-nums text-foreground">{formatShare(p.protocolOwnedShare)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {c.protocolOwnedUsd !== undefined && (
        <div className="flex justify-between text-muted-foreground">
          <span>Held by Phoenix contracts</span>
          <span className="tabular-nums text-foreground">{formatUsd(c.protocolOwnedUsd)}</span>
        </div>
      )}
    </div>
  );
}

/** Pools in the order they are listed; the earlier pool held phUSD liquidity until late October. */
const POOL_LABELS: [string, string][] = [
  ['phUSD_sUSDS', 'phUSD/sUSDS'],
  ['Antimatter_sUSDS', 'Antimatter/sUSDS'],
  ['phUSD_sUSDS_earlier', 'earlier phUSD/sUSDS pool'],
];

/** Protocol-owned share of a pool category, as one line of copy. */
function ownedNote(key: TvlCategoryKey, day: TvlDay): string | null {
  const c = day.categories[key];
  if (key === 'phoenixPools' && c.pools) {
    const parts = POOL_LABELS.flatMap(([k, label]) => {
      const p = c.pools?.[k];
      return p && p.usd >= 1 ? [`${label} ${formatUsd(p.usd)}, ${formatShare(p.protocolOwnedShare)} protocol-owned`] : [];
    });
    return parts.join(' · ');
  }
  if (key === 'tokenPol' && c.pools) {
    return Object.entries(c.pools)
      .map(([name, p]) => `${name} ${formatUsd(p.usd)}`)
      .join(' · ');
  }
  if (key === 'staking' && c.tokens?.phUSD !== undefined) {
    return `${Math.round(c.tokens.phUSD).toLocaleString('en-US')} phUSD`;
  }
  return null;
}

/**
 * Stats tab: Phoenix total value locked, by category, with history. The visitor can pick a time
 * range, hide categories, pin a day from the chart and open any category for its detail.
 *
 * Every figure comes from `/tvl.json`, a daily mainnet snapshot written by the
 * phusd-tvl-snapshot Lambda (lambda-tvl/README.md has the counting rules). The yield and activity
 * cards below it read `/yield.json` and `/history.json` in the same way. The UI does no chain reads here, so the numbers are the same on every network and without a wallet.
 */
interface StatsTabProps {
  /** Owner of PhlimboV3 or an allowlisted admin (`VaultPage.hasAdminAccess`): sees the reading date and method notes. */
  hasAdminAccess?: boolean;
  /** Opens another tab from a category's button. Without it the buttons are not shown. */
  onNavigate?: (to: StatsDestination) => void;
}

export default function StatsTab({ hasAdminAccess = false, onNavigate }: StatsTabProps) {
  const { tvl, isLoading, isUnavailable } = useTvl();
  const days = useMemo(() => tvl?.days ?? [], [tvl]);
  const latest = days.length ? days[days.length - 1] : null;
  const hasLlama = (tvl?.defillama.length ?? 0) >= 2;
  // Until the snapshots are backfilled, DefiLlama's earlier series extends the category chart
  // back to launch, so one day of our own snapshots is enough once DefiLlama points exist before it.
  const hasEarlier = needsEarlyPoints(tvl?.defillama ?? [], days[0]?.date);
  const hasHistory = days.length >= 2 || (days.length >= 1 && hasEarlier);
  const [view, setView] = useState<ChartView | null>(null);
  const activeView: ChartView = view ?? (hasHistory ? 'categories' : 'defillama');

  // Interactivity: a history window, categories switched off in the chart, a pinned day shown in
  // the headline and breakdown, and which breakdown rows are opened up.
  const [range, setRangeState] = useState<TvlRange>('ALL');
  const [hidden, setHidden] = useState<ReadonlySet<TvlCategoryKey>>(new Set());
  const [pinned, setPinned] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<TvlCategoryKey>>(new Set());

  const [milestone, setMilestone] = useState<string | null>(null);
  const toggleMilestone = (id: string) => setMilestone((cur) => (cur === id ? null : id));

  const setRange = (r: TvlRange) => {
    setRangeState(r);
    setPinned(null);
    setMilestone(null);
  };
  const toggleHidden = (k: TvlCategoryKey) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else if (next.size < TVL_CATEGORIES.length - 1) next.add(k); // keep at least one layer drawn
      return next;
    });
  const toggleOpen = (k: TvlCategoryKey) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const lastDate = latest?.date ?? tvl?.defillama[tvl.defillama.length - 1]?.date;
  const start = rangeStart(range, lastDate);
  const rangeDays = useMemo(() => inRange(days, start), [days, start]);
  const rangeLlama = useMemo(() => inRange(tvl?.defillama ?? [], start), [tvl, start]);
  const rangeEarlier = hasEarlier ? rangeLlama : undefined;
  const showsEarly = !!rangeEarlier && rangeDays.length > 0 && rangeEarlier.some((p) => p.date < rangeDays[0].date);

  // The day the headline and breakdown describe, and the baseline their change is measured from.
  const shown = (pinned && days.find((d) => d.date === pinned)) || latest;
  const base = rangeDays[0] && shown && rangeDays[0].date < shown.date ? rangeDays[0] : undefined;
  const sinceLabel = base ? `since ${formatDay(base.date)}` : null;

  return (
    <div className="p-5">
      <div className="mb-5">
        <h2 className="text-2xl font-bold text-foreground mb-2">Stats</h2>
        <p className="text-sm text-muted-foreground">
          Value locked, yield earned and recent activity in Phoenix, read from Ethereum mainnet.
        </p>
      </div>

      <div className="flex flex-col gap-5">
        {isLoading && <p className="text-sm text-muted-foreground">Loading TVL…</p>}

        {!isLoading && (isUnavailable || !latest) && (
          <div className="rounded-xl border border-border p-5 text-sm text-muted-foreground">
            TVL figures are not available right now. Please check back later.
          </div>
        )}

        {latest && shown && (
          <>
            {/* Headline */}
            <div className="rounded-xl border border-border p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="text-xs uppercase tracking-wide text-muted-foreground">Total value locked</div>
                {(hasAdminAccess || shown !== latest) && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground" data-testid="tvl-shown-date">
                    {hasAdminAccess &&
                      (shown === latest ? `Latest reading, ${formatDay(shown.date)}` : `Reading on ${formatDay(shown.date)}`)}
                    {shown !== latest && (
                      <button
                        type="button"
                        onClick={() => setPinned(null)}
                        className="rounded border border-border px-2 py-0.5 text-foreground hover:bg-white/[0.06]"
                      >
                        Back to latest
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="mt-1 text-4xl font-bold tabular-nums text-foreground" data-testid="tvl-headline">
                {formatUsd(shown.totals.headline)}
              </div>
              {base && (
                <div className={`mt-1 text-sm tabular-nums ${changeTone(base.totals.headline, shown.totals.headline)}`} data-testid="tvl-change">
                  {changeText(base.totals.headline, shown.totals.headline)} {sinceLabel}
                </div>
              )}
              <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                <div>
                  <div className="text-muted-foreground">DefiLlama-comparable</div>
                  <div className="font-semibold tabular-nums text-foreground" data-testid="tvl-comparable">
                    {formatUsd(shown.totals.defillamaComparable)}
                  </div>
                  <div className="text-xs text-muted-foreground">Minting deposits and Stable Staker only</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Protocol-owned liquidity</div>
                  <div className="font-semibold tabular-nums text-foreground">{formatUsd(shown.totals.protocolOwned)}</div>
                  <div className="text-xs text-muted-foreground">LP held by Phoenix contracts</div>
                </div>
              </div>
            </div>

            {/* Breakdown */}
            <div className="rounded-xl border border-border">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-5 py-3">
                <span className="text-sm font-semibold text-foreground">By category</span>
                <span className="text-xs text-muted-foreground">Tap a row for the detail</span>
              </div>
              <ul>
                {TVL_CATEGORIES.map((key) => {
                  const usd = shown.categories[key].usd;
                  const share = shown.totals.headline > 0 ? usd / shown.totals.headline : 0;
                  const note = ownedNote(key, shown);
                  const isOpen = open.has(key);
                  const was = base?.categories[key].usd;
                  const change = changeText(was, usd);
                  return (
                    <li key={key} className="border-b border-border last:border-b-0">
                      <button
                        type="button"
                        onClick={() => toggleOpen(key)}
                        aria-expanded={isOpen}
                        className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-white/[0.03]"
                      >
                        <span
                          className="mt-1.5 inline-block h-2.5 w-2.5 flex-none rounded-sm"
                          style={{ background: CATEGORY_META[key].color }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="font-medium text-foreground">
                              {CATEGORY_META[key].label}
                              <span className="ml-1.5 text-xs text-muted-foreground" aria-hidden="true">
                                {isOpen ? '▾' : '▸'}
                              </span>
                            </span>
                            <span className="tabular-nums font-semibold text-foreground">{formatUsd(usd)}</span>
                          </div>
                          <div className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
                            <span>{CATEGORY_META[key].blurb}</span>
                            <span className="tabular-nums">{formatShare(share)}</span>
                          </div>
                          {change && (
                            <div className={`mt-0.5 text-right text-xs tabular-nums ${changeTone(was, usd)}`}>
                              {change} {sinceLabel}
                            </div>
                          )}
                          {note && !isOpen && <div className="mt-0.5 text-xs text-muted-foreground">{note}</div>}
                        </div>
                      </button>
                      {isOpen && (
                        <div className="px-5 pb-3 pl-[2.6rem]">
                          <CategoryDetail categoryKey={key} day={shown} />
                        </div>
                      )}
                      {onNavigate && (
                        <div className="px-5 pb-3.5 pl-[2.6rem]">
                          <button
                            type="button"
                            onClick={() => onNavigate(CATEGORY_ACTIONS[key].to)}
                            className="rounded-lg border border-pxusd-orange-400 px-3.5 py-1.5 text-[13px] font-semibold text-pxusd-orange-300 hover:bg-white/[0.06]"
                          >
                            {CATEGORY_ACTIONS[key].label} <span aria-hidden="true">→</span>
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* History */}
            {(hasHistory || hasLlama) && (
              <div className="rounded-xl border border-border p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm font-semibold text-foreground">History</div>
                  <SegmentedControl<TvlRange>
                    ariaLabel="Time range"
                    value={range}
                    onChange={setRange}
                    options={TVL_RANGES.map((r) => ({ value: r.value, label: r.label }))}
                  />
                  {hasHistory && hasLlama && (
                    <SegmentedControl<ChartView>
                      ariaLabel="Chart view"
                      value={activeView}
                      onChange={setView}
                      options={[
                        { value: 'categories', label: 'By category' },
                        { value: 'defillama', label: 'DefiLlama view' },
                      ]}
                    />
                  )}
                </div>
                {activeView === 'categories' && hasHistory ? (
                  <>
                    <TvlChart
                      mode="categories"
                      days={rangeDays}
                      earlier={rangeEarlier}
                      hidden={hidden}
                      selected={pinned ?? null}
                      onSelect={setPinned}
                      milestones={MILESTONES}
                      activeMilestone={milestone}
                      onMilestone={toggleMilestone}
                    />
                    <MilestoneList
                      milestones={MILESTONES}
                      from={showsEarly ? rangeEarlier?.[0]?.date : rangeDays[0]?.date}
                      to={rangeDays[rangeDays.length - 1]?.date}
                      active={milestone}
                      onToggle={toggleMilestone}
                    />
                    <div className="mt-3 flex flex-wrap gap-x-2 gap-y-1.5 text-xs" role="group" aria-label="Show or hide categories">
                      {TVL_CATEGORIES.map((k) => {
                        const on = !hidden.has(k);
                        return (
                          <button
                            key={k}
                            type="button"
                            aria-pressed={on}
                            onClick={() => toggleHidden(k)}
                            className={[
                              'flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition-colors',
                              on ? 'border-border text-foreground' : 'border-transparent text-muted-foreground line-through opacity-60',
                            ].join(' ')}
                          >
                            <span
                              className="inline-block h-2 w-2 rounded-sm"
                              style={{ background: on ? CATEGORY_META[k].color : 'transparent', outline: `1px solid ${CATEGORY_META[k].color}` }}
                            />
                            {CATEGORY_META[k].label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      Tap a category to show or hide it. Click or tap the chart to see that day in full above; the
                      arrow keys step through the days.
                    </p>
                    {showsEarly && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        Before {formatDay(days[0].date)} the chart shows deposits as DefiLlama lists them. The full
                        breakdown, including pools, staked phUSD and protocol token liquidity, starts on that day, when
                        daily snapshots begin.
                      </p>
                    )}
                  </>
                ) : hasLlama && tvl ? (
                  <>
                    <TvlChart mode="line" points={rangeLlama.length >= 2 ? rangeLlama : tvl.defillama} label="DefiLlama TVL" />
                    <p className="mt-3 text-xs text-muted-foreground">
                      Phoenix TVL as DefiLlama lists it, since launch. DefiLlama counts minting deposits and Stable
                      Staker only.
                    </p>
                  </>
                ) : null}
              </div>
            )}
          </>
        )}

        <YieldEarnedCard />
        <ActivityCard />

        {latest && hasAdminAccess && (
          /* Method (admins only) */
          <div className="text-xs leading-relaxed text-muted-foreground">
            <p>
              USDC, USDe and DOLA are valued at $1. phUSD ({formatPrice(latest.prices.phUSD)}) and Antimatter (
              {formatPrice(latest.prices.antimatter)}) are valued at their market price in their pools, not
              at $1. Each dollar is
              counted once: deposits, staked phUSD and pool liquidity are separate lines. Protocol-owned liquidity is
              held by Phoenix contracts; it is not locked forever.
            </p>
            <p className="mt-1">
              Last reading: {formatDay(latest.date)}, block {latest.block.toLocaleString('en-US')}. Readings are
              taken once a week.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
