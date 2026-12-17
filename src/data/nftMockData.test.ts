import { describe, it, expect } from 'vitest';
import {
  isBitcoinBuildupUsdc,
  nftStaticConfig,
  resolveNftPaymentToken,
  resolveNftStaticConfig,
} from './nftMockData';

const ACCUMULATOR = '0x7a2088a1bFc9d81c55368AE168C2C02570cB814F';
const ZERO = '0x0000000000000000000000000000000000000000';
const bitcoinBuildup = nftStaticConfig.find((c) => c.id === 4)!;

describe('resolveNftPaymentToken — Bitcoin Buildup (index 5) cutover gate', () => {
  it('pays Bitcoin Buildup in USDC at 6 dp when UsdcToWbtcAccumulator is live', () => {
    expect(resolveNftPaymentToken('WBTC', { UsdcToWbtcAccumulator: ACCUMULATOR })).toEqual({
      tokenDisplayName: 'USDC',
      decimals: 6,
      addressKey: 'USDC',
      priceKey: 'USDC',
    });
  });

  it.each([
    ['zero address', { UsdcToWbtcAccumulator: ZERO }],
    ['missing key', {}],
    ['no address book', null],
  ])('keeps legacy WBTC at 8 dp with a %s', (_label, addresses) => {
    expect(resolveNftPaymentToken('WBTC', addresses)).toEqual({
      tokenDisplayName: 'WBTC',
      decimals: 8,
      addressKey: 'WBTC',
      priceKey: 'BTC',
    });
  });

  it('matches the EYE/SCX/FLX payment token when live', () => {
    const live = { UsdcToWbtcAccumulator: ACCUMULATOR };
    const wbtc = resolveNftPaymentToken('WBTC', live);
    for (const prefix of ['EYE', 'SCX', 'Flax']) {
      expect(resolveNftPaymentToken(prefix, live)).toEqual(wbtc);
    }
  });

  it('leaves every other row unchanged by the accumulator address', () => {
    for (const prefix of ['EYE', 'SCX', 'Flax', 'USDS', 'USDC']) {
      expect(resolveNftPaymentToken(prefix, { UsdcToWbtcAccumulator: ACCUMULATOR })).toEqual(
        resolveNftPaymentToken(prefix, { UsdcToWbtcAccumulator: ZERO }),
      );
    }
    expect(resolveNftPaymentToken('USDS', null)).toMatchObject({ decimals: 18, addressKey: 'USDS' });
  });

  it('isBitcoinBuildupUsdc is case-insensitive about the zero address', () => {
    expect(isBitcoinBuildupUsdc({ UsdcToWbtcAccumulator: ACCUMULATOR.toLowerCase() })).toBe(true);
    expect(isBitcoinBuildupUsdc({ UsdcToWbtcAccumulator: ZERO })).toBe(false);
  });
});

describe('resolveNftStaticConfig', () => {
  it('overrides only display name and decimals, keeping tokenPrefix WBTC', () => {
    const live = resolveNftStaticConfig(bitcoinBuildup, { UsdcToWbtcAccumulator: ACCUMULATOR });
    expect(live).toEqual({ ...bitcoinBuildup, tokenDisplayName: 'USDC', decimals: 6 });
    expect(live.tokenPrefix).toBe('WBTC');
    expect(resolveNftStaticConfig(bitcoinBuildup, { UsdcToWbtcAccumulator: ZERO })).toEqual(bitcoinBuildup);
  });
});

describe('Bitcoin Buildup batch mint config (story 115)', () => {
  it('routes Bitcoin Buildup through the nudgeless WbtcBatchNFTMinter', () => {
    expect(bitcoinBuildup.batchEnabled).toBe(true);
    expect(bitcoinBuildup.batchMinterKey).toBe('WbtcBatchNFTMinter');
  });

  it('keeps the batch fields through resolveNftStaticConfig, with USDC once live', () => {
    const resolved = resolveNftStaticConfig(bitcoinBuildup, { UsdcToWbtcAccumulator: ACCUMULATOR });
    expect(resolved.batchEnabled).toBe(true);
    expect(resolved.batchMinterKey).toBe('WbtcBatchNFTMinter');
    expect(resolved.tokenDisplayName).toBe('USDC');
    expect(resolved.decimals).toBe(6);
  });

  it('gives every mintable NFT its own distinct batch minter key', () => {
    const keys = nftStaticConfig.filter((c) => c.batchEnabled).map((c) => c.batchMinterKey);
    expect(keys.every(Boolean)).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
