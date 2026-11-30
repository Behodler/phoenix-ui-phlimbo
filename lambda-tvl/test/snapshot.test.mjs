// @vitest-environment node
import { encodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import { ABI, CLIENTS, PHOENIX_POOLS, STRATEGIES, TOKENS, UNIBOOST } from '../lib/config.mjs';
import { EARLIER_POOL, buildCalls, computeSnapshot, isOptional } from '../lib/snapshot.mjs';
import { AT, FIXTURE } from './fixture.mjs';

const WETH = TOKENS.WETH.address;

describe('buildCalls', () => {
  it('produces unique keys', () => {
    const keys = buildCalls().map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('reads every strategy for every client, and every pool', () => {
    const keys = new Set(buildCalls().map((c) => c.key));
    const clientCount = Object.values(CLIENTS).reduce((a, g) => a + Object.keys(g).length, 0);
    const strategyReads = [...keys].filter((k) => k.startsWith('strategy.'));
    expect(strategyReads).toHaveLength(Object.keys(STRATEGIES).length * clientCount);
    for (const name of Object.keys(PHOENIX_POOLS)) expect(keys.has(`pool.${name}.pol`)).toBe(true);
    for (const name of Object.keys(UNIBOOST)) expect(keys.has(`uniboost.${name}.lp`)).toBe(true);
  });

  it('encodes every call (a mis-checksummed address would make viem throw on the whole multicall)', () => {
    for (const c of buildCalls()) {
      expect(() => encodeFunctionData({ abi: ABI, functionName: c.functionName, args: c.args }), c.key).not.toThrow();
      expect(() => encodeFunctionData({ abi: ABI, functionName: 'balanceOf', args: [c.address] }), c.key).not.toThrow();
    }
  });

  it('matches the fixture key set exactly', () => {
    expect(buildCalls().map((c) => c.key).sort()).toEqual(Object.keys(FIXTURE).sort());
  });
});

describe('computeSnapshot on the 2026-11-30 mainnet reads', () => {
  const snap = computeSnapshot(FIXTURE, AT);

  it('stamps the UTC date and block', () => {
    expect(snap.date).toBe('2026-11-30');
    expect(snap.block).toBe(AT.block);
    expect(snap.partial).toBeUndefined();
  });

  it('prices phUSD and Antimatter from their Uniswap pools, not at $1', () => {
    expect(snap.prices.phUSD).toBeCloseTo(0.867, 3);
    expect(snap.prices.antimatter).toBeCloseTo(0.987, 3);
    expect(snap.prices.eth).toBeCloseTo(1651.79, 2);
  });

  it('counts the legacy minter USDe under minting', () => {
    // 189.75 for the current minter + 3,751.52 still held for the old one.
    expect(snap.categories.minting.tokens.USDe).toBeCloseTo(3941.28, 1);
    expect(snap.categories.minting.usd).toBeCloseTo(33231.72, 1);
  });

  it('adds the stakers idle balances to Stable Staker', () => {
    expect(snap.categories.stableStaker.usd).toBeCloseTo(9468.87, 1);
  });

  it('values staked phUSD at the pool price', () => {
    expect(snap.categories.staking.tokens.phUSD).toBeCloseTo(17252.61, 1);
    expect(snap.categories.staking.usd).toBeCloseTo(14959.47, 1);
  });

  it('counts both Phoenix pools in full and reports the protocol-owned share', () => {
    const p = snap.categories.phoenixPools;
    expect(p.pools.phUSD_sUSDS.usd).toBeCloseTo(62556.16, 1);
    expect(p.pools.phUSD_sUSDS.protocolOwnedShare).toBeCloseTo(0.6386, 4);
    expect(p.pools.Antimatter_sUSDS.protocolOwnedShare).toBe(1);
    expect(p.usd).toBeCloseTo(67392.82, 1);
    expect(p.protocolOwnedUsd).toBeLessThan(p.usd);
  });

  it('values the Uniboost LP at twice its WETH side, plus pending USDC', () => {
    const t = snap.categories.tokenPol;
    expect(t.pools.EYE.weth).toBeCloseTo(0.5431, 4);
    expect(t.pools.Flax.usd).toBeCloseTo(114.2, 1); // includes 15.07 USDC on the dispatcher
    expect(t.usd).toBeCloseTo(3191.69, 1);
    expect(t.protocolOwnedUsd).toBe(t.usd);
  });

  it('totals: headline is all five categories, comparable is minting + Stable Staker', () => {
    const c = snap.categories;
    const sum = c.minting.usd + c.stableStaker.usd + c.staking.usd + c.phoenixPools.usd + c.tokenPol.usd;
    expect(snap.totals.headline).toBeCloseTo(sum, 1);
    expect(snap.totals.headline).toBeCloseTo(128244.57, 0);
    expect(snap.totals.defillamaComparable).toBeCloseTo(42700.59, 1);
  });
});

describe('computeSnapshot edge cases', () => {
  it('finds the WETH side whichever slot WETH is in', () => {
    const r = FIXTURE['uniboost.EYE.reserves'];
    const flipped = {
      ...FIXTURE,
      'uniboost.EYE.reserves': [r[1], r[0], r[2]],
      'uniboost.EYE.token0': WETH,
    };
    const a = computeSnapshot(FIXTURE, AT).categories.tokenPol.pools.EYE;
    const b = computeSnapshot(flipped, AT).categories.tokenPol.pools.EYE;
    expect(b.usd).toBe(a.usd);
    expect(b.weth).toBe(a.weth);
  });

  it('finds the sUSDS side whichever slot sUSDS is in', () => {
    const r = FIXTURE['pool.phUSD_sUSDS.reserves'];
    const flipped = {
      ...FIXTURE,
      'pool.phUSD_sUSDS.reserves': [r[1], r[0], r[2]],
      'pool.phUSD_sUSDS.token0': TOKENS.phUSD.address,
    };
    expect(computeSnapshot(flipped, AT).prices.phUSD).toBe(computeSnapshot(FIXTURE, AT).prices.phUSD);
  });

  it('counts a failed read as zero and lists it in partial', () => {
    const r = { ...FIXTURE, 'staking.PhlimboV3': null };
    delete r['uniboost.SCX.lp'];
    const snap = computeSnapshot(r, AT);
    expect(snap.categories.staking.usd).toBe(0);
    expect(snap.categories.tokenPol.pools.SCX.usd).toBe(0);
    expect(snap.partial).toEqual(['staking.PhlimboV3', 'uniboost.SCX.lp']);
  });

  it('never lets the minting row fall below the minters own balances', () => {
    // A vault total that reads lower than the client sum (rounding, a stale rate) must not
    // under-count the minters.
    const r = { ...FIXTURE, 'vault.DOLA.rate': 1n };
    const snap = computeSnapshot(r, AT);
    expect(snap.categories.minting.tokens.DOLA).toBeCloseTo(14658.23, 1);
  });

  it('a missing pool prices its token at zero rather than throwing', () => {
    const r = { ...FIXTURE, 'pool.phUSD_sUSDS.reserves': [0n, 0n, 0] };
    const snap = computeSnapshot(r, AT);
    expect(snap.prices.phUSD).toBe(0);
    expect(snap.categories.staking.usd).toBe(0);
  });
});

describe('history: retired contracts and the earlier pool', () => {
  it('treats only retired contracts and the earlier pool as optional', () => {
    expect(isOptional('strategy.DOLA_autoDOLA.PhusdStableMinter')).toBe(true);
    expect(isOptional('vault.USDe_v0.shares')).toBe(true);
    expect(isOptional('staking.PhlimboV1')).toBe(true);
    expect(isOptional('earlier.balances')).toBe(true);
    expect(isOptional('strategy.DOLA.PhusdStableMinter')).toBe(false);
    expect(isOptional('staking.PhlimboV3')).toBe(false);
    expect(isOptional('pool.phUSD_sUSDS.reserves')).toBe(false);
  });

  it('a failed optional read counts as zero but is not listed in partial', () => {
    const snap = computeSnapshot({ ...FIXTURE, 'staking.PhlimboV1': null, 'earlier.balances': null }, AT);
    expect(snap.partial).toBeUndefined();
    expect(snap.categories.staking.tokens.phUSD).toBeCloseTo(17252.61, 1);
  });

  it('adds retired strategies and older farms to the same token rows', () => {
    const r = {
      ...FIXTURE,
      'strategy.DOLA_v1.LegacyPhusdStableMinter': 1000n * 10n ** 18n, // no vault: clients only
      'vault.USDC_v1.shares': 500n * 10n ** 18n,
      'vault.USDC_v1.rate': 1_000_000n, // 1 USDC per share
      'strategy.USDC_v1.StableStakerV1': 100_000_000n, // 100 USDC of it is staked
      'staking.PhlimboV1': 2000n * 10n ** 18n,
    };
    const base = computeSnapshot(FIXTURE, AT).categories;
    const c = computeSnapshot(r, AT).categories;
    expect(c.minting.tokens.DOLA - base.minting.tokens.DOLA).toBeCloseTo(1000, 3);
    expect(c.minting.tokens.USDC - base.minting.tokens.USDC).toBeCloseTo(400, 3);
    expect(c.stableStaker.tokens.USDC - base.stableStaker.tokens.USDC).toBeCloseTo(100, 3);
    expect(c.staking.tokens.phUSD - base.staking.tokens.phUSD).toBeCloseTo(2000, 3);
  });

  it('leaves the earlier pool out while it is empty', () => {
    expect(computeSnapshot(FIXTURE, AT).categories.phoenixPools.pools[EARLIER_POOL]).toBeUndefined();
  });

  it('counts the earlier pool in full, with its protocol-owned share, and prices phUSD there when it is deeper', () => {
    // A September-like day: 20k sUSDS against 24k phUSD in the earlier pool, the Uniswap pair empty.
    const r = {
      ...FIXTURE,
      'pool.phUSD_sUSDS.reserves': [0n, 0n, 0],
      'earlier.balances': [20_000n * 10n ** 18n, 24_000n * 10n ** 18n],
      'earlier.supply': 30_000n * 10n ** 18n,
      'earlier.pol0': 15_000n * 10n ** 18n,
      'earlier.pol1': 3_000n * 10n ** 18n,
    };
    const snap = computeSnapshot(r, AT);
    const rate = Number(FIXTURE['sUSDS.rate']) / 1e18;
    const pool = snap.categories.phoenixPools.pools[EARLIER_POOL];
    expect(pool.usd).toBeCloseTo(2 * 20_000 * rate, 1);
    expect(pool.protocolOwnedShare).toBeCloseTo(0.6, 4);
    expect(pool.tokens).toEqual({ phUSD: 24_000, sUSDS: 20_000 });
    expect(snap.prices.phUSD).toBeCloseTo((20_000 * rate) / 24_000, 5);
    expect(snap.partial).toBeUndefined();
  });
});
