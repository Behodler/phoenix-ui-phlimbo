/**
 * Pure building blocks for the Market tab's "Buy orders": limit orders to buy
 * phUSD with USDC, USDe or DOLA that earn Antimatter in the Stable Staker while
 * they wait. One `EarningBuyOrders` contract per coin.
 *
 * Limits are whole cents ("ticks", 1 to 99). The contract guarantees that an
 * order's average price, fees included, never goes above its limit.
 */
import { encodeFunctionData, erc20Abi, maxUint256, type Address } from 'viem';
import { phlimboV3Abi } from '@behodler/phase2-wagmi-hooks';
import type { BuyOrderAddressKey } from '../types/contracts';
import type { StablePoolId } from '../data/stableStakerPools';
import { SECONDS_PER_YEAR } from '../utils/stakingMath';
import type { RewardStream } from './earnings';
import type { EncodedCall } from './walletCalls';
import { earningBuyOrdersAbi } from './earningBuyOrdersAbi';

export const MIN_TICK = 1;
export const MAX_TICK = 99;
/** Uniswap V2 keeps 0.3% of a trade. */
const POOL_FEE_KEPT = 0.997;

export const BUY_ORDER_KEYS: Record<StablePoolId, BuyOrderAddressKey> = {
  usdc: 'EarningBuyOrdersUSDC',
  usde: 'EarningBuyOrdersUSDe',
  dola: 'EarningBuyOrdersDola',
};

export const tickPrice = (tick: number) => tick / 100;
export const clampTick = (tick: number) => Math.min(MAX_TICK, Math.max(MIN_TICK, Math.round(tick)));
/** A starting point for the slider: 3 cents or so below the market. */
export const suggestedTick = (price: number) => clampTick(Math.floor(price * 100) - 3);

/**
 * Pool price at which an order starts to buy. It sits a little below the limit,
 * because the limit already includes the pool fee, the cut paid to whoever
 * triggers the order, and the cost of converting the coin.
 */
export function triggerPrice(tick: number, keeperFeeBps: number, conversionCostBps: number): number {
  return tickPrice(tick) * POOL_FEE_KEPT * (1 - keeperFeeBps / 10_000) * (1 - conversionCostBps / 10_000);
}

/** How far the price has to fall to reach `target`, as a fraction. 0 or less means it is already there. */
export const dropTo = (price: number, target: number) => 1 - target / price;

/**
 * The farm's yearly yield for phUSD bought at `price`. The farm pays a fixed
 * stream of USDC per phUSD staked, so a lower price earns more per dollar spent
 * (the rebound effect). Undefined while nobody is staked.
 */
export function farmYieldAt(farm: RewardStream, price: number): number | undefined {
  const value = farm.totalStaked * price;
  return value > 0 ? (farm.perSecond * SECONDS_PER_YEAR) / value : undefined;
}

/** What the Stable Staker books for a deposit: some pools (USDe) take a fixed haircut. */
export const creditedAmount = (amount: number, haircutBps: number) => amount * (1 - haircutBps / 10_000);

// ---------------------------------------------------------------------------
// Orders and the waiting ladder
// ---------------------------------------------------------------------------

/** One entry of `ordersOf`. Orders at the same limit are merged by the contract. */
export interface BuyOrder {
  coin: StablePoolId;
  tick: number;
  generation: number;
  /** Unspent stablecoin, in the coin's own decimals. */
  stableLeft: bigint;
  /** phUSD bought and not collected yet (18 dp). */
  phUsd: bigint;
  /** Antimatter earned and not collected yet (18 dp). */
  antimatter: bigint;
}

export type OrderStatus = 'Waiting' | 'Partly filled' | 'Filled';

/** The contract retires an order with less than one coin left, so that counts as filled. */
export function orderStatus(o: Pick<BuyOrder, 'stableLeft' | 'phUsd'>, decimals: number): OrderStatus {
  if (o.stableLeft < 10n ** BigInt(decimals)) return 'Filled';
  return o.phUsd > 0n ? 'Partly filled' : 'Waiting';
}

export interface LadderRow {
  tick: number;
  mine: number;
  others: number;
}

/**
 * Every cent from just above the market to 12 cents below it, plus any price
 * further out that has an order waiting or is the chosen limit. Highest first.
 */
export function ladderRows(
  { price, tick, total, mine }: { price: number; tick: number; total: ReadonlyMap<number, number>; mine: ReadonlyMap<number, number> },
): LadderRow[] {
  const market = price * 100;
  const high = clampTick(Math.ceil(market) + 1);
  const low = clampTick(Math.floor(market) - 12);
  const shown = new Set([tick, ...[...total].filter(([, v]) => v >= 1).map(([t]) => t)]);
  for (let t = low; t <= high; t++) shown.add(t);
  return [...shown].sort((a, b) => b - a).map((t) => {
    const own = mine.get(t) ?? 0;
    return { tick: t, mine: own, others: Math.max(0, (total.get(t) ?? 0) - own) };
  });
}

// ---------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------

export interface LabelledCall extends EncodedCall {
  label: string;
}

const approve = (spender: Address, amount: bigint) =>
  encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, amount] });

/** Every approval is for the exact amount the next call spends. */
export function placeCalls(
  p: { coin: Address; symbol: string; orders: Address; tick: number; amount: bigint; allowance: bigint },
): LabelledCall[] {
  return [
    ...(p.allowance < p.amount ? [{ label: `Approve ${p.symbol}`, to: p.coin, data: approve(p.orders, p.amount) }] : []),
    {
      label: 'Place the order',
      to: p.orders,
      data: encodeFunctionData({ abi: earningBuyOrdersAbi, functionName: 'place', args: [p.tick, p.amount] }),
    },
  ];
}

export function collectCall(orders: Address, o: Pick<BuyOrder, 'tick' | 'generation'>): LabelledCall {
  return {
    label: 'Collect',
    to: orders,
    data: encodeFunctionData({ abi: earningBuyOrdersAbi, functionName: 'collect', args: [o.tick, o.generation] }),
  };
}

/**
 * Collect, then stake the phUSD that was already there when this was built. A
 * purchase that lands in between only adds phUSD, and that stays in the wallet.
 */
export function collectAndStakeCalls(
  p: { orders: Address; order: BuyOrder; phUsd: Address; farm: Address; wallet: Address; allowance: bigint },
): LabelledCall[] {
  const amount = p.order.phUsd;
  return [
    collectCall(p.orders, p.order),
    ...(p.allowance < amount ? [{ label: 'Approve phUSD', to: p.phUsd, data: approve(p.farm, amount) }] : []),
    {
      label: 'Stake phUSD',
      to: p.farm,
      data: encodeFunctionData({ abi: phlimboV3Abi, functionName: 'stake', args: [amount, p.wallet] }),
    },
  ];
}

/** Takes back everything unspent, and pays out what the order bought and earned. */
export function cancelCall(orders: Address, o: Pick<BuyOrder, 'tick' | 'generation'>): LabelledCall {
  return {
    label: 'Cancel the order',
    to: orders,
    data: encodeFunctionData({ abi: earningBuyOrdersAbi, functionName: 'cancel', args: [o.tick, o.generation, maxUint256] }),
  };
}
