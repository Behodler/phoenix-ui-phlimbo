import { useMemo } from 'react';
import { useYield, yieldSeriesKeys } from '../../../hooks/useYield';
import YieldChart from './YieldChart';
import { yieldSeries } from './yieldFormat';

/**
 * Stats tab "Yield" card: an all-time stacked chart of the gross yield the protocol's yield
 * strategies generate each week, from `/yield.json` (written by the phusd-yield-indexer Lambda,
 * lambda-yield/README.md). Self-contained, so it works whether or not `tvl.json` is available.
 */
export default function YieldCard() {
  const { data, isLoading, isUnavailable } = useYield();
  const weeks = useMemo(() => data?.weeks ?? [], [data]);
  const series = useMemo(() => (data ? yieldSeries(yieldSeriesKeys(data), data.strategies) : []), [data]);

  return (
    <div className="rounded-xl border border-border p-5" data-testid="yield-card">
      <div className="mb-3">
        <div className="text-sm font-semibold text-foreground">Yield</div>
        <div className="text-xs text-muted-foreground">
          Gross yield generated each week by the protocol&apos;s yield strategies
        </div>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading yield…</p>
      ) : isUnavailable || !data ? (
        <p className="text-sm text-muted-foreground">Yield history is not available right now.</p>
      ) : weeks.length < 2 ? (
        <p className="text-sm text-muted-foreground">Not enough history yet</p>
      ) : (
        <>
          <YieldChart weeks={weeks} series={series} />
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {series.map((s) => (
              <span key={s.key} className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-sm" style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            Gross yield is measured when each strategy&apos;s surplus is collected, and spread evenly over the time
            since the previous collection. The latest week is still accruing.
          </p>
        </>
      )}
    </div>
  );
}
