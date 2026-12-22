import type { BuyOrders } from '../../../hooks/useBuyOrders';
import { farmYieldAt, ladderRows, tickPrice } from '../../../lib/buyOrders';
import { fmt, toNum } from '../../../lib/uniV2Math';
import { FOCUS_RING } from '../marketUni/styles';
import { CARD, DIM, UNKNOWN } from './styles';

export interface OrdersLadderProps {
  state: BuyOrders;
  price: number;
  tick: number;
  onTick: (tick: number) => void;
}

const COLS = 'grid grid-cols-[44px_minmax(0,1fr)_60px_48px] items-center gap-2.5';

/** Every order waiting, across the three coins (one coin counted as one dollar), by limit price. */
export default function OrdersLadder({ state, price, tick, onTick }: OrdersLadderProps) {
  const total = new Map<number, number>();
  const mine = new Map<number, number>();
  const known = state.coins.every((c) => c.depth);
  for (const c of state.coins) for (const [t, v] of c.depth ?? []) total.set(t, (total.get(t) ?? 0) + v);
  for (const o of state.mine ?? []) {
    const decimals = state.coins.find((c) => c.config.id === o.coin)?.config.decimals ?? 18;
    mine.set(o.tick, (mine.get(o.tick) ?? 0) + toNum(o.stableLeft, decimals));
  }

  const rows = ladderRows({ price, tick, total, mine });
  const most = Math.max(1, ...rows.map((r) => r.mine + r.others));
  const sum = [...total.values()].reduce((a, b) => a + b, 0);
  const firstBelow = rows.findIndex((r) => tickPrice(r.tick) < price);
  const now = (
    <div key="now" className="flex h-7 items-center gap-2.5 text-sm font-bold text-foreground">
      phUSD now ${fmt(price, 3)}
      <span className="h-0.5 flex-1 bg-white" />
    </div>
  );

  return (
    <div className={CARD}>
      <div className="mb-3.5 flex items-baseline justify-between gap-3">
        <h4 className="m-0 text-lg font-semibold text-foreground">Orders waiting</h4>
        <span className={`text-sm ${DIM}`}>{known ? `$${fmt(sum, 0)} in total` : UNKNOWN}</span>
      </div>
      {!known ? (
        <p className={`m-0 text-sm ${DIM}`}>Loading the orders…</p>
      ) : (
        <>
          <div className={`${COLS} mb-1.5 text-[13px] ${DIM}`}>
            <span>Price</span>
            <span />
            <span className="text-right">Waiting</span>
            <span className="text-right">Yield</span>
          </div>
          <div className="grid gap-[3px]">
            {rows.map((r, i) => {
              const value = r.mine + r.others;
              const y = state.farm && farmYieldAt(state.farm, tickPrice(r.tick));
              const on = r.tick === tick;
              return [
                i === firstBelow && now,
                <button
                  key={r.tick}
                  type="button"
                  aria-pressed={on}
                  aria-label={`Use $${fmt(tickPrice(r.tick), 2)}. $${fmt(value, 0)} waiting.`}
                  onClick={() => onTick(r.tick)}
                  className={`${COLS} ${i > 0 && rows[i - 1].tick - r.tick > 1 ? 'mt-2' : ''} h-6 w-full rounded text-left text-sm hover:bg-pxusd-teal-700 ${FOCUS_RING} ${on ? 'text-foreground' : DIM}`}
                >
                  <span>${fmt(tickPrice(r.tick), 2)}</span>
                  <span
                    className="flex h-3 overflow-hidden rounded-[3px] bg-pxusd-teal-700"
                    style={on ? { outline: '1px dashed var(--pxusd-orange-400)', outlineOffset: 2 } : undefined}
                  >
                    <span className="bg-pxusd-orange-400" style={{ width: `${(r.mine / most) * 100}%` }} />
                    <span className="bg-pxusd-teal-300" style={{ width: `${(r.others / most) * 100}%` }} />
                  </span>
                  <span className="text-right">{value >= 1 ? `$${fmt(value, 0)}` : ''}</span>
                  <span className="text-right text-pxusd-orange-300">{y === undefined ? UNKNOWN : `${fmt(y * 100, y < 1 ? 1 : 0)}%`}</span>
                </button>,
              ];
            })}
            {firstBelow < 0 && now}
          </div>
          <div className={`mt-3.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] ${DIM}`}>
            <Key className="bg-pxusd-orange-400">Yours</Key>
            <Key className="bg-pxusd-teal-300">Everyone else</Key>
            <span>Tap a price to use it</span>
          </div>
        </>
      )}
    </div>
  );
}

function Key({ className, children }: { className: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-3 w-3 rounded-[3px] ${className}`} />
      {children}
    </span>
  );
}
