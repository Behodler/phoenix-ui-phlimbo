import { useMemo, useState } from 'react';
import SegmentedControl from '../../ui/SegmentedControl';
import { TVL_CATEGORIES, useTvl } from '../../../hooks/useTvl';
import type { TvlCategoryKey, TvlDay } from '../../../hooks/useTvl';
import TvlChart from './TvlChart';
import YieldCard from './YieldCard';
import { CATEGORY_META, formatDay, formatPrice, formatShare, formatUsd, needsEarlyPoints } from './tvlFormat';

type ChartView = 'categories' | 'defillama';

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
 * Stats tab: Phoenix total value locked, by category, with daily history.
 *
 * Every figure comes from `/tvl.json`, a daily mainnet snapshot written by the
 * phusd-tvl-snapshot Lambda (lambda-tvl/README.md has the counting rules). The UI does no
 * chain reads here, so the numbers are the same on every network and without a wallet.
 */
export default function StatsTab() {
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

  return (
    <div className="p-5">
      <div className="mb-5">
        <h2 className="text-2xl font-bold text-foreground mb-2">Stats</h2>
        <p className="text-sm text-muted-foreground">
          Total value locked in Phoenix, read from Ethereum mainnet.
        </p>
      </div>

      <div className="flex flex-col gap-5">
        {isLoading && <p className="text-sm text-muted-foreground">Loading TVL…</p>}

        {!isLoading && (isUnavailable || !latest) && (
          <div className="rounded-xl border border-border p-5 text-sm text-muted-foreground">
            TVL figures are not available right now. Please check back later.
          </div>
        )}

        {latest && (
          <>
            {/* Headline */}
            <div className="rounded-xl border border-border p-5">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">Total value locked</div>
              <div className="mt-1 text-4xl font-bold tabular-nums text-foreground" data-testid="tvl-headline">
                {formatUsd(latest.totals.headline)}
              </div>
              <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                <div>
                  <div className="text-muted-foreground">DefiLlama-comparable</div>
                  <div className="font-semibold tabular-nums text-foreground" data-testid="tvl-comparable">
                    {formatUsd(latest.totals.defillamaComparable)}
                  </div>
                  <div className="text-xs text-muted-foreground">Minting deposits and Stable Staker only</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Protocol-owned liquidity</div>
                  <div className="font-semibold tabular-nums text-foreground">{formatUsd(latest.totals.protocolOwned)}</div>
                  <div className="text-xs text-muted-foreground">LP held by Phoenix contracts</div>
                </div>
              </div>
            </div>

            {/* Breakdown */}
            <div className="rounded-xl border border-border">
              <div className="border-b border-border px-5 py-3 text-sm font-semibold text-foreground">By category</div>
              <ul>
                {TVL_CATEGORIES.map((key) => {
                  const usd = latest.categories[key].usd;
                  const share = latest.totals.headline > 0 ? usd / latest.totals.headline : 0;
                  const note = ownedNote(key, latest);
                  return (
                    <li key={key} className="flex items-start gap-3 border-b border-border px-5 py-3 last:border-b-0">
                      <span
                        className="mt-1.5 inline-block h-2.5 w-2.5 flex-none rounded-sm"
                        style={{ background: CATEGORY_META[key].color }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="font-medium text-foreground">{CATEGORY_META[key].label}</span>
                          <span className="tabular-nums font-semibold text-foreground">{formatUsd(usd)}</span>
                        </div>
                        <div className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
                          <span>{CATEGORY_META[key].blurb}</span>
                          <span className="tabular-nums">{formatShare(share)}</span>
                        </div>
                        {note && <div className="mt-0.5 text-xs text-muted-foreground">{note}</div>}
                      </div>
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
                    <TvlChart mode="categories" days={days} earlier={hasEarlier ? tvl?.defillama : undefined} />
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      {TVL_CATEGORIES.map((k) => (
                        <span key={k} className="flex items-center gap-1.5">
                          <span className="inline-block h-2 w-2 rounded-sm" style={{ background: CATEGORY_META[k].color }} />
                          {CATEGORY_META[k].label}
                        </span>
                      ))}
                    </div>
                    {hasEarlier && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        Before {formatDay(days[0].date)} the chart shows deposits as DefiLlama lists them. The full
                        breakdown, including pools, staked phUSD and protocol token liquidity, starts on that day, when
                        daily snapshots begin.
                      </p>
                    )}
                  </>
                ) : hasLlama && tvl ? (
                  <>
                    <TvlChart mode="line" points={tvl.defillama} label="DefiLlama TVL" />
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

        {/* Yield: outside the TVL gate, so it shows whether or not tvl.json is available */}
        <YieldCard />

        {latest && (
          /* Method */
          <div className="text-xs leading-relaxed text-muted-foreground">
            <p>
              USDC, USDe and DOLA are valued at $1. phUSD ({formatPrice(latest.prices.phUSD)}) and Antimatter (
              {formatPrice(latest.prices.antimatter)}) are valued at their market price in their pools, not
              at $1. Each dollar is
              counted once: deposits, staked phUSD and pool liquidity are separate lines. Protocol-owned liquidity is
              held by Phoenix contracts; it is not locked forever.
            </p>
            <p className="mt-1">Last reading: {formatDay(latest.date)}, block {latest.block.toLocaleString('en-US')}.</p>
          </div>
        )}
      </div>
    </div>
  );
}
