/**
 * Pure math for the "What could I earn?" calculator. It compares putting the same
 * USDC into the phUSD farm or into the Stable Staker's USDC pool.
 *
 * Both results are what the user would hold in USDC at the end, after selling
 * any phUSD into the Uniswap pool. They include the pool's 0.3% fee, the price
 * moved by the user's own trade, and the way a new deposit shrinks its own share
 * of a fixed reward stream. Reward rates are held flat and gas is left out.
 */
import { toNum, type PoolState } from './uniV2Math';

const FEE = 0.997;

/** The phUSD pool in plain numbers: phUSD on one side, its USD value on the other. */
export interface SimplePool {
  phUsd: number;
  usd: number;
}

export function simplePool(p: PoolState): SimplePool {
  return { phUsd: toNum(p.rPh, 18), usd: toNum(p.rS, 18) * toNum(p.spx, 18) };
}

const swapOut = (amountIn: number, reserveIn: number, reserveOut: number) =>
  (amountIn * FEE * reserveOut) / (reserveIn + amountIn * FEE);

/** phUSD received for `usd` at today's reserves. */
export const buyPhUsd = (pool: SimplePool, usd: number) => swapOut(usd, pool.usd, pool.phUsd);

/** USD received for `phUsd` once trading has moved the same pool to `exitPrice`. */
export function sellPhUsdAt(pool: SimplePool, phUsd: number, exitPrice: number): number {
  const k = pool.phUsd * pool.usd;
  return swapOut(phUsd, Math.sqrt(k / exitPrice), Math.sqrt(k * exitPrice));
}

/** A reward stream shared by everyone in a pool, in human units. */
export interface RewardStream {
  perSecond: number;
  totalStaked: number;
}

/** Reward earned by adding `amount` to a pool, counting its own dilution. */
export function streamReward({ perSecond, totalStaked }: RewardStream, amount: number, seconds: number): number {
  return amount > 0 ? (perSecond * seconds * amount) / (totalStaked + amount) : 0;
}

export interface EarningsInput {
  usdIn: number;
  seconds: number;
  exitPrice: number;
  pool: SimplePool;
  /** phUSD farm: USDC per second, phUSD staked. */
  farm: RewardStream;
  /** Stable Staker USDC pool: Antimatter per second, USDC staked. */
  staker: RewardStream;
}

export interface FarmOutcome {
  phUsdBought: number;
  usdcEarned: number;
  saleUsd: number;
  total: number;
}

export function farmOutcome({ usdIn, seconds, exitPrice, pool, farm }: EarningsInput): FarmOutcome {
  const phUsdBought = buyPhUsd(pool, usdIn);
  const usdcEarned = streamReward(farm, phUsdBought, seconds);
  const saleUsd = sellPhUsdAt(pool, phUsdBought, exitPrice);
  return { phUsdBought, usdcEarned, saleUsd, total: usdcEarned + saleUsd };
}

export interface StakerOutcome {
  antimatterEarned: number;
  /** Antimatter annihilated against the same amount of USDC. 0 when that would lose money. */
  annihilated: number;
  usdcWithdrawn: number;
  saleUsd: number;
  total: number;
}

/**
 * Annihilating `m` Antimatter uses `m` of the staked USDC and gives `2m` phUSD.
 * It is only counted when selling that phUSD beats keeping the USDC, which also
 * rules it out at $0.50 and below, where the app blocks it.
 */
export function stakerOutcome({ usdIn, seconds, exitPrice, pool, staker }: EarningsInput): StakerOutcome {
  const antimatterEarned = streamReward(staker, usdIn, seconds);
  const matched = Math.min(antimatterEarned, usdIn);
  const sale = matched > 0 ? sellPhUsdAt(pool, 2 * matched, exitPrice) : 0;
  const worthIt = sale > matched;
  const annihilated = worthIt ? matched : 0;
  const saleUsd = worthIt ? sale : 0;
  const usdcWithdrawn = usdIn - annihilated;
  return { antimatterEarned, annihilated, usdcWithdrawn, saleUsd, total: usdcWithdrawn + saleUsd };
}

/** Slider range: $0.50 to $1.10, stretched if the live price sits outside it. */
export function exitPriceRange(livePrice: number): { min: number; max: number } {
  return {
    min: Math.min(0.5, Math.floor(livePrice * 80) / 100),
    max: Math.max(1.1, Math.ceil(livePrice * 120) / 100),
  };
}
