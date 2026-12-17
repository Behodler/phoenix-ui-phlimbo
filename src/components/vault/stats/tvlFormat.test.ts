import { describe, expect, it } from 'vitest';
import { changePct, formatDay, formatSignedPct, formatSignedUsd, inRange, rangeStart, gridValues, formatPrice, formatShare, formatUsd, niceMax, stackDays } from './tvlFormat';
import { day } from './tvlTestDays';

describe('tvlFormat', () => {
  it('formats dollars', () => {
    expect(formatUsd(128244.57)).toBe('$128,245');
    expect(formatUsd(128244.57, true)).toBe('$128.2K');
    expect(formatUsd(Number.NaN)).toBe('—');
  });

  it('formats shares and prices', () => {
    expect(formatShare(0.6386)).toBe('63.9%');
    expect(formatShare(1)).toBe('100%');
    expect(formatPrice(0.867084)).toBe('$0.867');
    expect(formatPrice(0)).toBe('—');
  });

  it('formats a UTC date', () => {
    expect(formatDay('2026-11-30')).toBe('30 Nov 2026');
  });

  it('niceMax rounds up to a round gridline', () => {
    expect(niceMax(128_244)).toBe(150_000);
    expect(niceMax(42_700)).toBe(50_000);
    expect(niceMax(21_000)).toBe(25_000);
    expect(niceMax(0)).toBe(1);
  });

  it('gridValues picks round steps', () => {
    expect(gridValues(150_000)).toEqual([0, 50_000, 100_000, 150_000]);
    expect(gridValues(200_000)).toEqual([0, 50_000, 100_000, 150_000, 200_000]);
    expect(gridValues(250_000)).toEqual([0, 50_000, 100_000, 150_000, 200_000, 250_000]);
  });

  it('stackDays accumulates bottom-up in category order', () => {
    const [s] = stackDays([day('2026-11-30', [1, 2, 3, 4, 5])]);
    expect(s.values).toEqual([1, 2, 3, 4, 5]);
    expect(s.tops).toEqual([1, 3, 6, 10, 15]);
    expect(s.total).toBe(15);
  });

  it('changePct handles a zero start', () => {
    expect(changePct(100, 110)).toBeCloseTo(0.1);
    expect(changePct(0, 110)).toBeNull();
  });
});

describe('earlyPoints', () => {
  it('puts DefiLlama points before the first snapshot in the bottom layer only', async () => {
    const { earlyPoints } = await import('./tvlFormat');
    const pts = earlyPoints(
      [
        { date: '2026-10-01', usd: 30000 },
        { date: '2026-10-23', usd: 40000 },
      ],
      '2026-10-23',
    );
    expect(pts).toHaveLength(1);
    expect(pts[0].values).toEqual([30000, 0, 0, 0, 0]);
    expect(pts[0].tops).toEqual([30000, 30000, 30000, 30000, 30000]);
    expect(pts[0].early).toBe(true);
  });

  it('works out a history window and filters to it', () => {
    expect(rangeStart('ALL', '2026-12-08')).toBeNull();
    expect(rangeStart('1M', '2026-12-08')).toBe('2026-11-08');
    const pts = [{ date: '2026-11-01' }, { date: '2026-11-08' }, { date: '2026-12-08' }];
    expect(inRange(pts, '2026-11-08').map((p) => p.date)).toEqual(['2026-11-08', '2026-12-08']);
    expect(inRange(pts, null)).toHaveLength(3);
  });

  it('formats signed changes with a true minus sign', () => {
    expect(formatSignedUsd(1234.4)).toBe('+$1,234');
    expect(formatSignedUsd(-1234.4)).toBe('\u2212$1,234');
    expect(formatSignedPct(0.0963)).toBe('+9.6%');
    expect(formatSignedPct(-0.031)).toBe('\u22123.1%');
    expect(formatSignedPct(null)).toBeNull();
  });

  it('leaves hidden categories out of the stack', () => {
    const [p] = stackDays([day('2026-11-30', [10, 20, 30, 40, 50])], new Set(['stableStaker', 'tokenPol'] as const));
    expect(p.values).toEqual([10, 0, 30, 40, 0]);
    expect(p.total).toBe(80);
  });
});
