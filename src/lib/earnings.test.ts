import { describe, it, expect } from 'vitest';
import { buyPhUsd, exitPriceRange, farmOutcome, sellPhUsdAt, stakerOutcome, streamReward, type EarningsInput } from './earnings';

const YEAR = 31_536_000;
const pool = { usd: 29_500, phUsd: 29_500 / 0.87 };
const base: EarningsInput = {
  usdIn: 1000, seconds: YEAR, exitPrice: 0.87, pool,
  farm: { perSecond: 1000 / YEAR, totalStaked: 9000 },
  staker: { perSecond: 1200 / YEAR, totalStaked: 9000 },
};

describe('pool trades', () => {
  it('matches the constant-product formula and never beats the spot price', () => {
    expect(buyPhUsd(pool, 1000)).toBeCloseTo((997 * pool.phUsd) / (29_500 + 997), 6);
    expect(buyPhUsd(pool, 1000)).toBeLessThan(1000 / 0.87);
    expect(sellPhUsdAt(pool, 1000, 0.7)).toBeLessThan(700);
  });
  it('a round trip at an unchanged price loses money', () => {
    expect(sellPhUsdAt(pool, buyPhUsd(pool, 1000), 0.87)).toBeLessThan(1000);
  });
});

describe('streamReward', () => {
  it('counts the dilution of the new deposit', () => {
    expect(streamReward({ perSecond: 1, totalStaked: 900 }, 100, 10)).toBeCloseTo(1, 9);
    expect(streamReward({ perSecond: 1, totalStaked: 0 }, 100, 10)).toBeCloseTo(10, 9);
    expect(streamReward({ perSecond: 1, totalStaked: 0 }, 0, 10)).toBe(0);
  });
});

describe('outcomes', () => {
  it('farm total is the USDC earned plus what the phUSD sells for', () => {
    const o = farmOutcome(base);
    expect(o.usdcEarned).toBeCloseTo((1000 * o.phUsdBought) / (9000 + o.phUsdBought), 6);
    expect(o.total).toBeCloseTo(o.usdcEarned + o.saleUsd, 9);
  });
  it('staker annihilates one USDC per Antimatter for two phUSD', () => {
    const o = stakerOutcome(base);
    expect(o.antimatterEarned).toBeCloseTo(120, 6);
    expect(o.usdcWithdrawn).toBeCloseTo(880, 6);
    expect(o.saleUsd).toBeCloseTo(sellPhUsdAt(pool, 240, 0.87), 6);
  });
  it('never annihilates at a loss', () => {
    for (const exitPrice of [0.5, 0.45]) {
      const o = stakerOutcome({ ...base, exitPrice });
      expect(o.annihilated).toBe(0);
      expect(o.total).toBe(1000);
    }
  });
  it('annihilates no more than the principal', () => {
    expect(stakerOutcome({ ...base, exitPrice: 1, staker: { perSecond: 1, totalStaked: 0 } }).annihilated).toBe(1000);
  });
  it('is zero for a zero deposit', () => {
    expect(farmOutcome({ ...base, usdIn: 0 }).total).toBe(0);
    expect(stakerOutcome({ ...base, usdIn: 0 }).total).toBe(0);
  });
});

it('exitPriceRange always contains the live price', () => {
  expect(exitPriceRange(0.87)).toEqual({ min: 0.5, max: 1.1 });
  for (const p of [0.3, 1.5]) {
    const { min, max } = exitPriceRange(p);
    expect(min).toBeLessThan(p);
    expect(max).toBeGreaterThan(p);
  }
});
