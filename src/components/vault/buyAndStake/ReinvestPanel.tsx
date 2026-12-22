import { useBuyAndStake } from '../../../hooks/useBuyAndStake';
import { usePhusdPool } from '../../../hooks/usePhusdPool';
import { useReinvestGasUsd } from '../../../hooks/useReinvestGasUsd';
import { reinvestAdvice } from '../../../lib/buyAndStake';
import { fmt, fmtUnits, impactTone, pct, toNum } from '../../../lib/uniV2Math';
import BuyAndStakeAction from './BuyAndStakeAction';
import StatRow from './StatRow';

export interface ReinvestPanelProps {
  /** Claimable USDC, 6 dp. */
  pendingUsdc: bigint;
  paused: boolean;
  minimumStake: bigint;
  onDone: () => void;
  /** Other tokens the claim pays out, which are left in the wallet. */
  otherReward?: string;
}

/** Claim sub-tab: claim the farm's USDC, buy phUSD with it and add that to the stake. */
export default function ReinvestPanel({ pendingUsdc, paused, minimumStake, onDone, otherReward }: ReinvestPanelProps) {
  const state = useBuyAndStake({ kind: 'reinvest', usdcIn: pendingUsdc, minimumStake, onDone });
  const gasUsd = useReinvestGasUsd(usePhusdPool());
  const { quote } = state;
  const { verdict, gasShare, waitForUsd } = reinvestAdvice(toNum(pendingUsdc, 6), gasUsd);

  if (!state.available || !state.connected) return null;

  const blocked = paused
    ? 'The farm is paused'
    : pendingUsdc === 0n
      ? 'Nothing to reinvest yet'
      : quote.quoting
        ? 'Getting a price…'
        : !quote.valid
          ? 'No price available'
          : state.impactTooHigh
            ? 'Too large for the pool'
            : quote.minOutWei < minimumStake
              ? 'Below the smallest stake'
              : null;

  return (
    <section aria-label="Reinvest" className="mt-4 rounded-xl border border-border bg-white/[0.03] p-4">
      <h3 className="text-[15px] font-bold text-pxusd-white">Reinvest</h3>
      <p className="mb-3 mt-1 text-[12.5px] text-muted-foreground">
        Claims your USDC, buys phUSD with it and adds that to your stake.
        {otherReward ? ` Your ${otherReward} goes to your wallet as usual.` : ''}
      </p>
      <div className="mb-3.5 space-y-1.5">
        <StatRow label="Added to your stake, at least">{quote.valid ? `${fmtUnits(quote.minOutWei, 18, 2)} phUSD` : '—'}</StatRow>
        <StatRow label="Extra cost from trade size" tone={impactTone(quote.impact)}>{quote.valid ? pct(quote.impact) : '—'}</StatRow>
        <StatRow label="Estimated gas">
          {gasUsd === null ? '—' : `about $${fmt(gasUsd, 2)}${gasShare !== null ? ` (${fmt(gasShare * 100, 1)}% of the reward)` : ''}`}
        </StatRow>
      </div>
      {blocked === null && verdict === 'worth-it' && (
        <p className="mb-3.5 text-[12.5px] text-green-400">Gas is a small share of this reward.</p>
      )}
      {blocked === null && verdict === 'wait' && waitForUsd !== null && (
        <p className="mb-3.5 text-[12.5px] text-pxusd-yellow-400">
          Better to wait. Gas takes a large share of this reward. It drops to 5% from about ${fmt(Math.ceil(waitForUsd), 0)}.
        </p>
      )}
      <BuyAndStakeAction
        state={state}
        verb={verdict === 'wait' ? 'Reinvest anyway' : 'Reinvest'}
        blocked={blocked}
        muted={verdict === 'wait'}
      />
    </section>
  );
}
