import { describe, it, expect } from 'vitest';
import { happeningItems } from './happeningNow';

const whale = { free: 2, total: 4, percent: 50, paused: false, lockedOut: false };
const bonfire = { amount: 12, perDay: 2, max: 30, paused: false };
const boost = { percent: 15, stables: ['USDe'], paused: false };
const one = (r: Parameters<typeof happeningItems>[0]) => happeningItems(r)[0];

describe('happeningItems', () => {
  it('leaves out anything that could not be read', () => {
    expect(happeningItems({})).toEqual([]);
    expect(happeningItems({ boost }).map((i) => i.target)).toEqual(['annihilate']);
  });
  it('offers a whale batch only when this wallet could take it', () => {
    expect(one({ whale })).toMatchObject({ active: true, text: 'Batch of 4 at 50% off' });
    for (const p of [{ free: 0 }, { paused: true }, { lockedOut: true }]) expect(one({ whale: { ...whale, ...p } }).active).toBe(false);
  });
  it('lights the bonfire from half full and says when it fills', () => {
    expect(one({ bonfire })).toMatchObject({ active: false, text: '12 Antimatter, full in 9d' });
    expect(one({ bonfire: { ...bonfire, amount: 15 } }).active).toBe(true);
    expect(one({ bonfire: { ...bonfire, amount: 30 } }).text).toBe('30 Antimatter, full');
    expect(one({ bonfire: { ...bonfire, amount: 29.9 } }).text).toContain('full in 2h');
    expect(one({ bonfire: { ...bonfire, amount: 30, perDay: 0 } })).toMatchObject({ active: false, text: 'Off right now' });
    expect(one({ bonfire: { ...bonfire, max: null } }).active).toBe(false);
  });
  it('names the boosted stablecoins', () => {
    expect(one({ boost })).toMatchObject({ active: true, text: '+15% phUSD with USDe' });
    expect(one({ boost: { ...boost, stables: [] } }).active).toBe(false);
    expect(one({ boost: { ...boost, paused: true } }).active).toBe(false);
  });
  it('shows waiting yield without calling it an opportunity', () => {
    expect(one({ yieldUsd: 12.4 })).toMatchObject({ active: false, text: '$12.40 of yield waiting' });
  });
});
