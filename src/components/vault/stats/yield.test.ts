import { describe, expect, it } from 'vitest';
import type { YieldWeek } from '../../../hooks/useYield';
import { parseYield, yieldSeriesKeys } from '../../../hooks/useYield';
import { UNKNOWN_SERIES_COLOR, YIELD_SERIES_META, formatWeek, stackWeeks, yieldSeries } from './yieldFormat';
import { yieldTestDoc } from './yieldTestDoc';

describe('parseYield', () => {
  it('parses a valid v1 document', () => {
    const doc = yieldTestDoc();
    const out = parseYield(JSON.parse(JSON.stringify(doc)));
    expect(out).not.toBeNull();
    expect(out?.strategies.map((s) => s.key)).toEqual(['USDC', 'USDe', 'DOLA']);
    expect(out?.weeks).toHaveLength(12);
    expect(out?.weeks[11].provisional).toBe(true);
    expect(out?.weeks[0].provisional).toBe(false);
    expect(out?.weeks[0].total).toBe(60);
  });

  it('rejects another schema version, a non-object and missing arrays', () => {
    expect(parseYield({ ...yieldTestDoc(), version: 2 })).toBeNull();
    expect(parseYield('nope')).toBeNull();
    expect(parseYield({ version: 1, strategies: [] })).toBeNull();
    expect(parseYield({ version: 1, weeks: [] })).toBeNull();
  });

  it('drops malformed weeks but keeps good ones', () => {
    const good = { week: '2026-11-30', usd: { USDC: 1, USDe: 2 }, total: 3, provisional: true };
    const out = parseYield({
      version: 1,
      chainId: 1,
      generatedAt: 'x',
      strategies: [{ key: 'USDC', label: 'USDC (autoUSD)', token: 'USDC', retiredAt: null }],
      weeks: [
        good,
        { week: '30 Nov 2026', usd: { USDC: 1 }, total: 1 },
        { week: '2026-11-23', usd: { USDC: 'one' }, total: 1 },
        { week: '2026-11-23', usd: { USDC: Number.NaN }, total: 1 },
        { week: '2026-11-23', usd: [1], total: 1 },
        { week: '2026-11-23', usd: { USDC: 1 }, total: null },
        { week: 5, usd: { USDC: 1 }, total: 1 },
        null,
      ],
    });
    expect(out?.weeks).toEqual([good]);
  });

  it('recomputes the total from the per-strategy values when it is off by more than a cent', () => {
    const out = parseYield({
      version: 1,
      strategies: [],
      weeks: [
        { week: '2026-11-23', usd: { USDC: 10, USDe: 5 }, total: 99 },
        { week: '2026-11-30', usd: { USDC: 10, USDe: 5 }, total: 15.005 },
      ],
    });
    expect(out?.weeks[0].total).toBe(15);
    expect(out?.weeks[1].total).toBe(15.005);
  });

  it('labels a strategy with its key when the label is missing', () => {
    const out = parseYield({ version: 1, strategies: [{ key: 'FOO' }], weeks: [] });
    expect(out?.strategies[0]).toEqual({ key: 'FOO', label: 'FOO', token: 'FOO', retiredAt: null });
  });
});

describe('yieldSeriesKeys', () => {
  it('lists strategies in order, then keys that only appear in weeks', () => {
    const doc = yieldTestDoc();
    doc.weeks[3].usd.NEW = 4;
    expect(yieldSeriesKeys(doc)).toEqual(['USDC', 'USDe', 'DOLA', 'NEW']);
  });
});

describe('stackWeeks', () => {
  const weeks: YieldWeek[] = [
    { week: '2026-11-23', usd: { USDC: 10, USDe: 5, DOLA: 2 }, total: 17, provisional: false },
    { week: '2026-11-30', usd: { USDC: 3, DOLA: 1 }, total: 4, provisional: true },
  ];

  it('stacks cumulatively in strategy order', () => {
    const out = stackWeeks(weeks, ['USDC', 'USDe', 'DOLA']);
    expect(out[0].tops).toEqual([10, 15, 17]);
    expect(out[0].values).toEqual([10, 5, 2]);
    expect(out[0].date).toBe('2026-11-23');
    // Order follows the keys given, not the object.
    expect(stackWeeks(weeks, ['DOLA', 'USDC', 'USDe'])[0].tops).toEqual([2, 12, 17]);
  });

  it('makes the total equal the top of the last layer', () => {
    for (const p of stackWeeks(weeks, ['USDC', 'USDe', 'DOLA'])) {
      expect(p.total).toBe(p.tops[p.tops.length - 1]);
    }
  });

  it('counts missing keys as 0', () => {
    const out = stackWeeks(weeks, ['USDC', 'USDe', 'DOLA', 'GONE']);
    expect(out[1].values).toEqual([3, 0, 1, 0]);
    expect(out[1].tops).toEqual([3, 3, 4, 4]);
    expect(out[1].total).toBe(4);
  });
});

describe('yieldSeries', () => {
  it('prefers the document label, then the meta label, and gives unknown keys a neutral colour', () => {
    const series = yieldSeries(['USDC', 'DOLA', 'NEW'], [{ key: 'USDC', label: 'Custom USDC', token: 'USDC', retiredAt: null }]);
    expect(series).toEqual([
      { key: 'USDC', label: 'Custom USDC', color: YIELD_SERIES_META.USDC.color },
      { key: 'DOLA', label: YIELD_SERIES_META.DOLA.label, color: 'var(--pxusd-orange-400)' },
      { key: 'NEW', label: 'NEW', color: UNKNOWN_SERIES_COLOR },
    ]);
  });
});

describe('formatWeek', () => {
  it('formats settled and provisional weeks', () => {
    expect(formatWeek('2026-11-30')).toBe('Week of 30 Nov 2026');
    expect(formatWeek('2026-11-30', true)).toBe('Week of 30 Nov 2026 · accruing (provisional)');
  });
});
