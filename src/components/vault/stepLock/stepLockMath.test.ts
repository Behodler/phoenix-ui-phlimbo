import { describe, it, expect } from 'vitest';
import {
  buildTiles,
  deriveStepLockStatus,
  eta,
  orderLockIds,
  untilFill,
  type LockKindInput,
  type StepLockDeriveInput,
} from './stepLockMath';

const kinds = (eye?: bigint, scx?: bigint, flx?: bigint): LockKindInput[] => [
  { id: 'EYE', dispatcherIndex: 1, priceRaw: eye },
  { id: 'SCX', dispatcherIndex: 2, priceRaw: scx },
  { id: 'FLX', dispatcherIndex: 3, priceRaw: flx },
];

describe('orderLockIds (cheapest first: the one NFT a new lock burns)', () => {
  it('puts the cheapest selected kind at ids[0] across differing prices', () => {
    const r = orderLockIds({ EYE: 2, SCX: 2, FLX: 1 }, kinds(10_960_000n, 10_720_000n, 10_040_000n));
    expect(r.ids).toEqual([3n, 2n, 1n]);
    expect(r.amounts).toEqual([1n, 2n, 2n]);
    expect(r.kinds).toEqual(['FLX', 'SCX', 'EYE']);
  });

  it('ignores the price of an unselected kind', () => {
    const r = orderLockIds({ EYE: 1, SCX: 3, FLX: 0 }, kinds(11n, 12n, 1n));
    expect(r.ids).toEqual([1n, 2n]);
    expect(r.amounts).toEqual([1n, 3n]);
  });

  it('breaks an all-equal tie EYE → SCX → FLX', () => {
    const r = orderLockIds({ EYE: 1, SCX: 1, FLX: 1 }, kinds(5n, 5n, 5n));
    expect(r.ids).toEqual([1n, 2n, 3n]);
  });

  it('breaks a partial tie by dispatcher index, after the cheaper kind', () => {
    // SCX and FLX tie at the bottom; EYE dearer.
    expect(orderLockIds({ EYE: 1, SCX: 1, FLX: 1 }, kinds(9n, 5n, 5n)).ids).toEqual([2n, 3n, 1n]);
    // EYE and FLX tie at the bottom; SCX dearer.
    expect(orderLockIds({ EYE: 2, SCX: 1, FLX: 4 }, kinds(5n, 9n, 5n)).ids).toEqual([1n, 3n, 2n]);
    // Two-kind tie, partial selection.
    expect(orderLockIds({ EYE: 0, SCX: 2, FLX: 2 }, kinds(5n, 7n, 7n)).ids).toEqual([2n, 3n]);
  });

  it('handles a single selected kind', () => {
    const r = orderLockIds({ EYE: 0, SCX: 0, FLX: 3 }, kinds(1n, 2n, 3n));
    expect(r).toEqual({ ids: [3n], amounts: [3n], kinds: ['FLX'] });
  });

  it('excludes zero-amount kinds from both ids and amounts', () => {
    const r = orderLockIds({ EYE: 0, SCX: 4, FLX: 0 }, kinds(1n, 2n, 3n));
    expect(r.ids).toEqual([2n]);
    expect(r.amounts).toEqual([4n]);
    expect(orderLockIds({ EYE: 0, SCX: 0, FLX: 0 }, kinds(1n, 2n, 3n))).toEqual({ ids: [], amounts: [], kinds: [] });
  });

  it('sorts an unpriced kind after every priced one', () => {
    expect(orderLockIds({ EYE: 1, SCX: 1, FLX: 1 }, kinds(undefined, 9n, 8n)).ids).toEqual([3n, 2n, 1n]);
  });
});

describe('untilFill / eta / buildTiles', () => {
  it('uses the live countdown for the next step and the interval beyond it', () => {
    expect(untilFill(3, 3, 100, 1000)).toBe(0);
    expect(untilFill(4, 3, 100, 1000)).toBe(100);
    expect(untilFill(6, 3, 100, 1000)).toBe(2100);
    expect(untilFill(4, 3, null, 1000)).toBeNull();
    expect(untilFill(5, 3, 100, null)).toBeNull();
  });

  it('formats ETAs, with "—" when unknown', () => {
    expect(eta(0)).toBe('arrived');
    expect(eta(1000)).toBe('<1h');
    expect(eta(18_000)).toBe('≈5h');
    expect(eta(97_200)).toBe('≈1d 3h');
    expect(eta(86_400)).toBe('≈1d');
    expect(eta(null)).toBe('—');
  });

  it('builds tiles 1..n+1', () => {
    const tiles = buildTiles(3, 'locked', 1, 3600, 7200);
    expect(tiles.map((t) => t.kind)).toEqual(['arrived', 'pending', 'pending', 'lapses']);
    expect(tiles.map((t) => t.eta)).toEqual(['arrived', '≈1h', '≈3h', '≈5h']);
  });
});

describe('deriveStepLockStatus', () => {
  const W = '0x00000000000000000000000000000000000000a1' as const;
  const O = '0x00000000000000000000000000000000000000b2' as const;
  const base: StepLockDeriveInput = {
    loaded: true,
    lockReadOk: true,
    enabled: true,
    paused: false,
    holder: undefined,
    reserved: 0,
    live: false,
    relockAllowedAt: 0,
    nowSec: 1_000_000,
    wallet: W,
  };

  it('loading until reads resolve', () => {
    expect(deriveStepLockStatus({ ...base, loaded: false })).toBe('loading');
  });

  it('unlocked: no holder, never locked (relockAllowedAt 0)', () => {
    expect(deriveStepLockStatus(base)).toBe('unlocked');
  });

  it('cooldown boundary: now < allowedAt is cooldown, now == allowedAt is unlocked', () => {
    expect(deriveStepLockStatus({ ...base, relockAllowedAt: 1_000_001 })).toBe('cooldown');
    expect(deriveStepLockStatus({ ...base, relockAllowedAt: 1_000_000 })).toBe('unlocked');
    expect(deriveStepLockStatus({ ...base, relockAllowedAt: 999_999 })).toBe('unlocked');
  });

  it('mine: the wallet holds a live lock (case-insensitive)', () => {
    expect(deriveStepLockStatus({ ...base, holder: W.toUpperCase().replace('0X', '0x') as `0x${string}`, reserved: 5, live: true })).toBe('mine');
  });

  it('other: another wallet holds a live lock; disconnected is also "other"', () => {
    expect(deriveStepLockStatus({ ...base, holder: O, reserved: 5, live: true })).toBe('other');
    expect(deriveStepLockStatus({ ...base, wallet: undefined, holder: O, reserved: 5, live: true })).toBe('other');
  });

  it('lapsed: a recorded lock that is no longer live, whoever holds it', () => {
    expect(deriveStepLockStatus({ ...base, holder: O, reserved: 3, live: false })).toBe('lapsed');
    expect(deriveStepLockStatus({ ...base, holder: W, reserved: 3, live: false })).toBe('lapsed');
  });

  it('unavailable: disabled or paused with no lock, or lockInfo() unreadable', () => {
    expect(deriveStepLockStatus({ ...base, enabled: false })).toBe('unavailable');
    expect(deriveStepLockStatus({ ...base, paused: true })).toBe('unavailable');
    expect(deriveStepLockStatus({ ...base, lockReadOk: false })).toBe('unavailable');
  });

  it('a recorded lock still shows while the gate is paused (pause only refuses new locks)', () => {
    expect(deriveStepLockStatus({ ...base, paused: true, holder: W, reserved: 4, live: true })).toBe('mine');
  });

  it('a zero-address holder is no lock', () => {
    expect(
      deriveStepLockStatus({ ...base, holder: '0x0000000000000000000000000000000000000000', live: false })
    ).toBe('unlocked');
  });
});
