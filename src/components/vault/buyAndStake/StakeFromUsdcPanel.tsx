import { useState } from 'react';
import { formatUnits } from 'viem';
import usdcIcon from '../../../assets/usdc-logo.svg';
import { useBuyAndStake } from '../../../hooks/useBuyAndStake';
import { clean, fmt, fmtUnits, impactTone, parseAmount, pct } from '../../../lib/uniV2Math';
import BuyAndStakeAction from './BuyAndStakeAction';
import StatRow from './StatRow';

export interface StakeFromUsdcPanelProps {
  /** Farm paused: nothing can be staked. */
  paused: boolean;
  /** `MINIMUM_STAKE`, 18 dp. */
  minimumStake: bigint;
  onDone: () => void;
}

/** Stake sub-tab, paying with USDC: buy phUSD on Uniswap and stake it in one go. */
export default function StakeFromUsdcPanel({ paused, minimumStake, onDone }: StakeFromUsdcPanelProps) {
  const [amount, setAmount] = useState('');
  const usdcIn = parseAmount(amount, 6);
  const state = useBuyAndStake({
    kind: 'stake', usdcIn, minimumStake,
    onDone: () => {
      setAmount('');
      onDone();
    },
  });
  const { quote, usdcBalance } = state;
  const price = quote.valid ? quote.inA / quote.outA : null;
  const over = usdcBalance !== undefined && usdcIn > usdcBalance;

  const blocked = !state.available
    ? 'Not available on this network'
    : !state.connected
      ? 'Connect your wallet'
      : paused
        ? 'The farm is paused'
        : usdcIn === 0n
          ? 'Enter an amount'
          : usdcBalance === undefined
            ? 'Loading your balance…'
            : over
              ? 'Not enough USDC'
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
    <div>
      <div className="mb-2 flex items-center justify-between">
        <label htmlFor="stake-from-usdc" className="text-[12px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">
          You pay
        </label>
        <button
          type="button"
          className="text-[12px] text-muted-foreground hover:text-pxusd-white disabled:opacity-50"
          disabled={!usdcBalance || state.busy}
          onClick={() => setAmount(formatUnits(usdcBalance ?? 0n, 6))}
        >
          Wallet: <span className="font-mono text-pxusd-white">{fmtUnits(usdcBalance ?? 0n, 6, 2)}</span> · MAX
        </button>
      </div>
      <div className="relative mb-3.5">
        <input
          id="stake-from-usdc"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={amount}
          disabled={state.busy}
          onChange={(e) => setAmount(clean(e.target.value))}
          className={`w-full rounded-xl border bg-card px-4 py-3 pr-24 text-card-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring ${over ? 'border-pxusd-pink-400' : 'border-input'}`}
        />
        <span className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-2 text-[13px] font-semibold">
          <img src={usdcIcon} alt="" className="h-5 w-5 rounded-full" /> USDC
        </span>
      </div>

      {usdcIn > 0n && (
        <div className="mb-3.5 space-y-1.5">
          <StatRow label="You stake at least">{quote.valid ? `${fmtUnits(quote.minOutWei, 18, 2)} phUSD` : '—'}</StatRow>
          <StatRow label="Price you pay">{price ? `$${fmt(price, 3)} per phUSD` : '—'}</StatRow>
          <StatRow label="Extra cost from trade size" tone={impactTone(quote.impact)}>{quote.valid ? pct(quote.impact) : '—'}</StatRow>
          {price !== null && price > 1 && (
            <p className="text-[12.5px] text-pxusd-yellow-400">
              Minting costs less right now. The Mint tab gives 1 phUSD for each USDC.
            </p>
          )}
          <p className="text-[12px] text-muted-foreground">
            The price can move while you confirm. If it moves by more than 0.5%, the purchase is cancelled. In one
            confirmation, any phUSD above the minimum stays in your wallet.
          </p>
        </div>
      )}

      <BuyAndStakeAction state={state} verb="Buy and stake" blocked={blocked} />
    </div>
  );
}
