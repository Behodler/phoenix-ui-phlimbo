import { useId, useState } from 'react';
import { formatUnits } from 'viem';
import { PLACE_ID, useBuyOrderRun, type BuyOrderActions } from '../../../hooks/useBuyOrderActions';
import type { BuyOrders } from '../../../hooks/useBuyOrders';
import type { StablePoolId } from '../../../data/stableStakerPools';
import { MAX_TICK, MIN_TICK, creditedAmount, dropTo, farmYieldAt, tickPrice, triggerPrice } from '../../../lib/buyOrders';
import { streamReward } from '../../../lib/earnings';
import { clean, fmt, fmtUnits, parseAmount, toNum } from '../../../lib/uniV2Math';
import { SECONDS_PER_YEAR } from '../../../utils/stakingMath';
import PressedToggle from '../marketUni/PressedToggle';
import { FOCUS_RING } from '../marketUni/styles';
import YieldCurve from './YieldCurve';
import { CARD, DIM, UNKNOWN } from './styles';

export interface OrderFormProps {
  state: BuyOrders;
  actions: BuyOrderActions;
  price: number;
  tick: number;
  onTick: (tick: number) => void;
}

const yieldText = (y: number | undefined) => (y === undefined ? UNKNOWN : `${fmt(y * 100, 1)}%`);

export default function OrderForm({ state, actions, price, tick, onTick }: OrderFormProps) {
  const ids = useId();
  const run = useBuyOrderRun();
  const [picked, setPicked] = useState<StablePoolId>('usdc');
  const [text, setText] = useState('');
  const coin = state.coins.find((c) => c.config.id === picked) ?? state.coins[0];
  if (!coin) return null;

  const { symbol, decimals, stakeIcon } = coin.config;
  const amount = parseAmount(text, decimals);
  const { balance, minOrder, haircutBps, keeperFeeBps, conversionCostBps, staker } = coin;
  const { farm } = state;
  const room =
    coin.totalCap !== undefined && coin.totalPrincipal !== undefined
      ? coin.totalCap > coin.totalPrincipal ? coin.totalCap - coin.totalPrincipal : 0n
      : undefined;

  const limit = tickPrice(tick);
  const trigger =
    keeperFeeBps !== undefined && conversionCostBps !== undefined ? triggerPrice(tick, keeperFeeBps, conversionCostBps) : undefined;
  const drop = trigger === undefined ? undefined : dropTo(price, trigger);

  const credited = haircutBps === undefined || amount === 0n ? undefined : creditedAmount(toNum(amount, decimals), haircutBps);
  const phUsdOut = credited === undefined ? undefined : credited / limit;
  const perDay = credited !== undefined && staker ? streamReward(staker, credited, 86_400) : undefined;
  const perYear = phUsdOut !== undefined && farm ? streamReward(farm, phUsdOut, SECONDS_PER_YEAR) : undefined;

  const blocked =
    coin.closed
      ? `${symbol} orders are closed`
      : coin.paused || state.stakerPaused
        ? 'New orders are paused'
        : !state.connected
          ? 'Connect your wallet'
          : amount === 0n
            ? 'Enter an amount'
            : balance === undefined || minOrder === undefined || room === undefined || coin.paused === undefined
              ? 'Loading…'
              : amount < minOrder
                ? `Enter ${fmtUnits(minOrder, decimals, 0)} ${symbol} or more`
                : amount > balance
                  ? `Not enough ${symbol}`
                  : amount > room
                    ? `Only room for ${fmtUnits(room, decimals, 0)} ${symbol} more`
                    : null;
  const busy = run.id !== null;

  const submit = async () => {
    if (await actions.place(coin, tick, amount)) setText('');
  };

  return (
    <div className={CARD}>
      <h4 className="m-0 mb-3.5 text-lg font-semibold text-foreground">New order</h4>

      {state.coins.length > 1 && (
        <PressedToggle<StablePoolId>
          ariaLabel="Coin to pay with"
          options={state.coins.map(({ config: c }) => ({ value: c.id, content: c.symbol, selected: c.id === coin.config.id }))}
          onSelect={(id) => {
            setPicked(id);
            setText('');
          }}
          groupClassName="mb-3.5 flex gap-1 rounded-xl border border-pxusd-teal-600 bg-pxusd-teal-950 p-1"
          buttonClassName="h-10 flex-1 rounded-[9px] border-none text-sm"
          onClassName="bg-pxusd-teal-600 text-pxusd-orange-300 font-bold"
          offClassName="bg-transparent text-[rgba(240,245,248,0.65)] font-semibold hover:text-foreground"
        />
      )}

      <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
        <label htmlFor={`${ids}a`} className={DIM}>You put in</label>
        <button
          type="button"
          disabled={!balance || busy}
          onClick={() => setText(formatUnits(balance ?? 0n, decimals))}
          className={`rounded ${DIM} hover:text-foreground disabled:hover:text-inherit ${FOCUS_RING}`}
        >
          Wallet: {balance === undefined ? UNKNOWN : fmtUnits(balance, decimals, 2)} · MAX
        </button>
      </div>
      <div className="flex h-14 items-center gap-2 rounded-xl border border-pxusd-teal-600 bg-pxusd-teal-950 px-3.5 focus-within:border-pxusd-orange-400">
        <input
          id={`${ids}a`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={text}
          disabled={busy}
          onChange={(e) => setText(clean(e.target.value))}
          className="w-full min-w-0 flex-1 bg-transparent text-xl font-semibold text-foreground outline-none"
        />
        <img src={stakeIcon} alt="" className="h-6 w-6 rounded-full" />
        <span className="font-semibold text-foreground">{symbol}</span>
      </div>

      <div className="mt-4 flex items-baseline justify-between gap-3">
        <label htmlFor={`${ids}p`} className={`text-sm ${DIM}`}>Most you will pay per phUSD</label>
        <span className="text-3xl font-bold text-foreground">${fmt(limit, 2)}</span>
      </div>
      <div className="flex items-center gap-2">
        <Step label="Lower the price by one cent" disabled={busy || tick <= MIN_TICK} onClick={() => onTick(tick - 1)}>−</Step>
        <input
          id={`${ids}p`}
          type="range"
          min={MIN_TICK}
          max={MAX_TICK}
          step={1}
          value={tick}
          disabled={busy}
          aria-valuetext={`$${fmt(limit, 2)}`}
          onChange={(e) => onTick(Number(e.target.value))}
          className="h-11 min-w-0 flex-1 cursor-pointer accent-pxusd-orange-400"
        />
        <Step label="Raise the price by one cent" disabled={busy || tick >= MAX_TICK} onClick={() => onTick(tick + 1)}>+</Step>
      </div>

      <div className="mb-3 mt-1 grid grid-cols-2 gap-2.5">
        <Tile
          label="Price has to drop"
          value={drop === undefined ? UNKNOWN : drop > 0 ? `${fmt(drop * 100, 1)}%` : 'None'}
          note={
            drop === undefined || trigger === undefined
              ? ''
              : drop > 0 ? `From $${fmt(price, 3)} to $${fmt(trigger, 3)}, with fees` : 'It would start buying straight away'
          }
        />
        <Tile
          hot
          label="Farm yield if you buy there"
          value={yieldText(farm && farmYieldAt(farm, limit))}
          note={`It is ${yieldText(farm && farmYieldAt(farm, price))} at the price now`}
        />
      </div>

      {farm && <YieldCurve farm={farm} price={price} limit={limit} />}
      <p className={`m-0 mb-2 mt-1 text-[13px] ${DIM}`}>
        The rebound effect: the farm pays out dollars, so a cheaper phUSD earns more for each dollar you spend. Yields use
        today’s payout and stakers, so your own stake lowers them a little, and a large order at a low price lowers them a lot.
      </p>

      <dl className="m-0 text-sm">
        <Row label="If it all fills">{phUsdOut === undefined ? UNKNOWN : `At least ${fmt(phUsdOut, 2)} phUSD`}</Row>
        <Row label="Then, staked in the farm">{perYear === undefined ? UNKNOWN : `About $${fmt(perYear, 2)} a year (${fmt((perYear / toNum(amount, decimals)) * 100, 1)}%)`}</Row>
        <Row label="While it waits">{perDay === undefined ? UNKNOWN : `About ${fmt(perDay, 3)} Antimatter a day`}</Row>
      </dl>

      {!!haircutBps && (
        <p className={`m-0 mt-2 text-[13px] ${DIM}`}>
          {symbol} is counted at {fmt(100 - haircutBps / 100, 1)}% when you deposit, and cancelling can cost up to another{' '}
          {fmt(haircutBps / 100, 1)}%. The Stable Staker already works this way for {symbol}.
        </p>
      )}

      <p
        className="m-0 mt-3 rounded-xl px-3.5 py-3 text-[13px] text-[#ffdcc0]"
        style={{ background: 'rgba(255,140,66,0.08)', border: '1px solid rgba(255,140,66,0.35)' }}
      >
        Orders fill when phUSD is falling, and it may keep falling afterwards. Your order might also never fill.
      </p>

      <button
        type="button"
        disabled={blocked !== null || busy}
        onClick={() => void submit()}
        className={`mt-3.5 h-[54px] w-full rounded-[14px] text-base font-bold ${FOCUS_RING} ${
          blocked !== null || busy ? 'cursor-not-allowed bg-pxusd-teal-600 text-[rgba(240,245,248,0.7)]' : 'phoenix-btn-primary !p-0'
        }`}
      >
        {run.id === PLACE_ID ? run.label : blocked ?? 'Place order'}
      </button>
    </div>
  );
}

function Tile({ label, value, note, hot }: { label: string; value: string; note: string; hot?: boolean }) {
  return (
    <div className={`rounded-xl border bg-pxusd-teal-950 p-3 ${hot ? 'border-pxusd-orange-400' : 'border-pxusd-teal-600'}`}>
      <span className={`block text-[13px] ${DIM}`}>{label}</span>
      <b className={`block text-2xl leading-tight ${hot ? 'text-pxusd-orange-300' : 'text-foreground'}`}>{value}</b>
      <span className={`block text-[13px] ${DIM}`}>{note}</span>
    </div>
  );
}

function Step({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`h-11 w-11 shrink-0 rounded-xl border border-pxusd-teal-600 bg-pxusd-teal-700 text-xl font-semibold text-foreground disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`}
    >
      {children}
    </button>
  );
}

function Row({ label, children }: { label: string; children: string }) {
  return (
    <div className="flex justify-between gap-4 border-t border-pxusd-teal-700 py-2 first:border-t-0">
      <dt className={DIM}>{label}</dt>
      <dd className="m-0 text-right font-semibold text-foreground">{children}</dd>
    </div>
  );
}
