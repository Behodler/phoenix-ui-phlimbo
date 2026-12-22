import { useMemo, useState } from 'react';
import SegmentedControl from '../../ui/SegmentedControl';
import { useYield, yieldSeriesKeys } from '../../../hooks/useYield';
import YieldChart from './YieldChart';
import { formatDay, formatUsd } from './tvlFormat';
import { cumulativeWeeks, summarizeYield, yieldSeries } from './yieldFormat';

type YieldView = 'total' | 'weekly';

/**
 * Stats tab: what the yield strategies have earned so far, the last finished week, and a chart
 * that switches between the running total and each week. Same `/yield.json` as the weekly card
 * under the Yield Funnel tab.
 */
export default function YieldEarnedCard() {
  const { data, isLoading, isUnavailable } = useYield();
  const [view, setView] = useState<YieldView>('total');
  const model = useMemo(() => {
    if (!data) return null;
    const keys = yieldSeriesKeys(data);
    return {
      series: yieldSeries(keys, data.strategies),
      summary: summarizeYield(data.weeks, keys),
      running: cumulativeWeeks(data.weeks, keys),
    };
  }, [data]);
  const summary = model?.summary;

  return (
    <div className="rounded-xl border border-border p-5" data-testid="yield-earned">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm font-semibold text-foreground">Yield earned</div>
        {summary && data && data.weeks.length >= 2 && (
          <SegmentedControl<YieldView>
            ariaLabel="Yield view"
            value={view}
            onChange={setView}
            options={[
              { value: 'total', label: 'Running total' },
              { value: 'weekly', label: 'Weekly' },
            ]}
          />
        )}
      </div>

      {isLoading ? (
        <p className="mt-2 text-sm text-muted-foreground">Loading yield…</p>
      ) : isUnavailable || !data || !model || !summary ? (
        <p className="mt-2 text-sm text-muted-foreground">Yield history is not available right now.</p>
      ) : (
        <>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <div>
              <div className="text-3xl font-bold tabular-nums text-foreground" data-testid="yield-total">
                {formatUsd(summary.total)}
              </div>
              <div className="text-xs text-muted-foreground">
                Earned by the yield strategies since {formatDay(summary.since)}
              </div>
            </div>
            {summary.lastFull && (
              <div>
                <div className="text-3xl font-bold tabular-nums text-foreground" data-testid="yield-last-week">
                  {formatUsd(summary.lastFull.total)}
                </div>
                <div className="text-xs text-muted-foreground">
                  Last full week, from {formatDay(summary.lastFull.week)}
                  {summary.previousFull && ` (${formatUsd(summary.previousFull.total)} the week before)`}
                </div>
              </div>
            )}
          </div>
          {data.weeks.length >= 2 && (
            <div className="mt-4">
              {view === 'total' ? (
                <YieldChart
                  weeks={model.running}
                  series={model.series}
                  ariaLabel="Total gross yield earned so far, by strategy"
                  totalLabel="Total so far"
                />
              ) : (
                <YieldChart weeks={data.weeks} series={model.series} />
              )}
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {model.series.map((s) => (
              <span key={s.key} className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-sm" style={{ background: s.color }} />
                {s.label}
                <span className="tabular-nums text-foreground">{formatUsd(summary.byKey[s.key] ?? 0)}</span>
              </span>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Gross yield from the USDC, USDe and DOLA strategies. The latest week is still accruing.
          </p>
        </>
      )}
    </div>
  );
}
