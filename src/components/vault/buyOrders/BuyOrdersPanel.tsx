import { useState } from 'react';
import { useBuyOrderActions } from '../../../hooks/useBuyOrderActions';
import { useBuyOrders } from '../../../hooks/useBuyOrders';
import { suggestedTick } from '../../../lib/buyOrders';
import OrderForm from './OrderForm';
import OrdersLadder from './OrdersLadder';
import YourOrders from './YourOrders';
import { DIM } from './styles';

/**
 * "Buy orders" on the Market tab: leave USDC, USDe or DOLA waiting for a chosen
 * phUSD price. It earns Antimatter in the Stable Staker until the order buys.
 */
export default function BuyOrdersPanel() {
  const state = useBuyOrders();
  const actions = useBuyOrderActions(state.refetch);
  const { price } = state;

  // Set once, when the price first arrives: a later price move must not change the limit under the user.
  const [tick, setTick] = useState<number | null>(null);
  if (tick === null && price !== undefined) setTick(suggestedTick(price));

  return (
    <section aria-label="Buy orders" className="flex flex-col gap-4">
      <div className="mx-auto max-w-[62ch] text-center">
        <h3 className="m-0 text-xl font-bold text-foreground">Buy phUSD at your price</h3>
        <p className={`m-0 mt-1.5 text-sm ${DIM}`}>
          Leave USDC, USDe or DOLA waiting for the price you want. It earns Antimatter until your order buys. The lower the
          price, the higher the farm yield on what you bought.
        </p>
      </div>

      {state.stakerPaused && (
        <p role="status" className="m-0 rounded-xl border border-pxusd-yellow-400 px-4 py-3 text-sm text-foreground">
          The Stable Staker is paused, so orders cannot be placed, filled or cancelled right now. Your orders are unchanged.
        </p>
      )}

      {price === undefined || tick === null ? (
        <p className={`m-0 py-8 text-center text-sm ${DIM}`}>Waiting for the phUSD price…</p>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <OrderForm state={state} actions={actions} price={price} tick={tick} onTick={setTick} />
          <OrdersLadder state={state} price={price} tick={tick} onTick={setTick} />
        </div>
      )}

      <YourOrders state={state} actions={actions} />
    </section>
  );
}
