import antimatterIcon from '../../../assets/antimatter.png';
import phUsdIcon from '../../../assets/phUSD.png';
import { orderId, useBuyOrderRun, type BuyOrderActions } from '../../../hooks/useBuyOrderActions';
import type { BuyOrderCoin, BuyOrders } from '../../../hooks/useBuyOrders';
import { orderStatus, tickPrice, type BuyOrder } from '../../../lib/buyOrders';
import { fmt, fmtUnits } from '../../../lib/uniV2Math';
import { FOCUS_RING } from '../marketUni/styles';
import { CARD, DIM } from './styles';

export default function YourOrders({ state, actions }: { state: BuyOrders; actions: BuyOrderActions }) {
  const { mine, coins } = state;
  return (
    <div className={CARD}>
      <h4 className="m-0 mb-2 text-lg font-semibold text-foreground">Your orders</h4>
      {!state.connected ? (
        <p className={`m-0 text-sm ${DIM}`}>Connect your wallet to see your orders.</p>
      ) : !mine ? (
        <p className={`m-0 text-sm ${DIM}`}>Loading your orders…</p>
      ) : mine.length === 0 ? (
        <p className={`m-0 text-sm ${DIM}`}>You have no orders yet.</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {mine.map((o) => {
            const coin = coins.find((c) => c.config.id === o.coin);
            return coin && <OrderCard key={`${o.coin}:${o.tick}:${o.generation}`} order={o} coin={coin} state={state} actions={actions} />;
          })}
        </ul>
      )}
    </div>
  );
}

function OrderCard({ order: o, coin, state, actions }: { order: BuyOrder; coin: BuyOrderCoin; state: BuyOrders; actions: BuyOrderActions }) {
  const run = useBuyOrderRun();
  const { symbol, decimals, stakeIcon } = coin.config;
  // Antimatter stays owed while the Stable Staker's claims are switched off.
  const canCollect = o.phUsd > 0n || (o.antimatter > 0n && (!!state.claimEnabled || !!coin.closed));
  // Once a contract is closed its coins no longer depend on the Stable Staker.
  const cancelBlocked = !coin.closed && (!!state.stakerPaused || !!coin.withdrawDisabled);
  const button = (action: 'collect' | 'stake' | 'cancel', text: string, onClick: () => void, off = false, primary = false) => (
    <button
      type="button"
      disabled={off || run.id !== null}
      onClick={onClick}
      className={`min-h-[44px] flex-1 basis-[150px] rounded-xl px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING} ${
        primary ? 'bg-pxusd-orange-400 text-pxusd-teal-950' : 'border border-pxusd-teal-600 bg-pxusd-teal-700 text-foreground hover:border-pxusd-teal-300'
      }`}
    >
      {run.id === orderId(o, action) ? run.label : text}
    </button>
  );

  return (
    <li className="border-t border-pxusd-teal-700 py-4 first:border-t-0 last:pb-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <b className="text-foreground">{symbol} order at ${fmt(tickPrice(o.tick), 2)} or less</b>
        <span className={`text-sm ${DIM}`}>{orderStatus(o, decimals)}</span>
      </div>
      <dl className="m-0 my-3 grid grid-cols-3 gap-2.5">
        <Figure icon={stakeIcon} label={`${symbol} waiting`} value={fmtUnits(o.stableLeft, decimals, 2)} />
        <Figure icon={phUsdIcon} label="phUSD bought" value={fmtUnits(o.phUsd, 18, 2)} />
        <Figure icon={antimatterIcon} label="Antimatter earned" value={fmtUnits(o.antimatter, 18, 4)} />
      </dl>
      <div className="flex flex-wrap gap-2.5">
        {o.phUsd > 0n && button('stake', 'Collect and stake phUSD', () => void actions.collectAndStake(coin, o), false, true)}
        {button('collect', 'Collect to wallet', () => void actions.collect(coin, o), !canCollect)}
        {o.stableLeft > 0n &&
          button('cancel', `Cancel, take back ${symbol}`, () => void actions.cancel(coin, o), cancelBlocked)}
      </div>
      {cancelBlocked && o.stableLeft > 0n && (
        <p className={`m-0 mt-2 text-[13px] ${DIM}`}>
          The Stable Staker is not allowing withdrawals right now, so this order cannot be cancelled yet.
        </p>
      )}
    </li>
  );
}

function Figure({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col justify-between">
      <dt className={`text-[13px] ${DIM}`}>{label}</dt>
      <dd className="m-0 flex flex-wrap items-center gap-x-1.5 text-base font-semibold text-foreground">
        <img src={icon} alt="" className="h-[18px] w-[18px] rounded-full" />
        <span className="[overflow-wrap:anywhere]">{value}</span>
      </dd>
    </div>
  );
}
