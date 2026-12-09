// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { computeWeeks, intervals, isoDate, observationPoints, spreadInterval, toUsd, WEEK, weekStart } from '../lib/weekly.mjs';

// Monday 2026-06-08 00:00:00 UTC.
const MON = Date.UTC(2026, 5, 8) / 1000;
const DAY = 86_400;
const E18 = 10n ** 18n;
const E6 = 10n ** 6n;

const strat = (key, decimals, deployTimestamp, deployBlock = 1000) => ({ key, decimals, deployTimestamp, deployBlock });
let n = 0;
const skim = (strategy, t, amount, block, { tx, logIndex = 0 } = {}) => ({
  strategy,
  txHash: tx ?? `0x${(++n).toString(16).padStart(64, '0')}`,
  logIndex,
  blockNumber: block,
  timestamp: t,
  amount: amount.toString(),
});

describe('weekStart / isoDate', () => {
  it('maps any instant to the Monday 00:00 UTC that starts its ISO week', () => {
    expect(isoDate(MON)).toBe('2026-06-08');
    expect(new Date(MON * 1000).getUTCDay()).toBe(1);
    expect(weekStart(MON)).toBe(MON);
    expect(weekStart(MON + 3 * DAY + 123)).toBe(MON);
    expect(weekStart(MON + WEEK - 1)).toBe(MON);
    expect(weekStart(MON + WEEK)).toBe(MON + WEEK);
    expect(weekStart(MON - 1)).toBe(MON - WEEK); // Sunday 23:59:59 belongs to the previous week
  });
});

describe('spreadInterval', () => {
  it('a skim spread over exactly 3 weeks gives exact thirds that sum exactly', () => {
    const acc = new Map();
    spreadInterval(acc, { from: MON, to: MON + 3 * WEEK, accrued: 300n * E6 });
    expect([...acc.entries()]).toEqual([
      [MON, 100n * E6],
      [MON + WEEK, 100n * E6],
      [MON + 2 * WEEK, 100n * E6],
    ]);
  });

  it('gives the remainder to the last week, so indivisible amounts still sum exactly', () => {
    const acc = new Map();
    spreadInterval(acc, { from: MON, to: MON + 3 * WEEK, accrued: 100n });
    expect([...acc.values()]).toEqual([33n, 33n, 34n]);
    expect([...acc.values()].reduce((a, b) => a + b, 0n)).toBe(100n);
  });

  it('splits an interval that starts mid-week by overlap seconds', () => {
    // Thursday 00:00 of week 0 → Thursday 00:00 of week 1: 4 days in week 0, 3 days in week 1.
    const acc = new Map();
    spreadInterval(acc, { from: MON + 3 * DAY, to: MON + WEEK + 3 * DAY, accrued: 7000n });
    expect(acc.get(MON)).toBe(4000n);
    expect(acc.get(MON + WEEK)).toBe(3000n);
  });

  it('books a zero-length interval in the week containing its end', () => {
    const acc = new Map();
    spreadInterval(acc, { from: MON + 2 * DAY, to: MON + 2 * DAY, accrued: 5n });
    expect([...acc.entries()]).toEqual([[MON, 5n]]);
  });
});

describe('observationPoints / intervals', () => {
  it('groups one skim tx (several clients) into a single summed point', () => {
    const s = strat('USDC', 6, MON);
    const tx = '0x' + 'ab'.repeat(32);
    const pts = observationPoints(
      s,
      [skim('USDC', MON + DAY, 2n, 1010, { tx, logIndex: 4 }), skim('USDC', MON + DAY, 3n, 1010, { tx, logIndex: 6 }), skim('DOLA', MON + DAY, 99n, 1010)],
      [],
    );
    expect(pts.map((p) => [p.kind, p.value])).toEqual([
      ['deploy', 0n],
      ['skim', 5n],
    ]);
  });

  it('accrual is pendingBefore(b) − pendingAfter(a): snapshot → skim → snapshot', () => {
    const s = strat('USDC', 6, MON, 1000);
    const pts = observationPoints(
      s,
      [skim('USDC', MON + 2 * DAY, 50n, 1200)],
      [
        { block: 1100, timestamp: MON + DAY, yields: { USDC: '30' } },
        { block: 1300, timestamp: MON + 3 * DAY, yields: { USDC: '20' } },
      ],
    );
    expect(intervals(pts).map((i) => i.accrued)).toEqual([
      30n, // deploy (0) → snapshot (30)
      20n, // snapshot (30) → skim (50)
      20n, // skim (0 after) → snapshot (20)
    ]);
  });

  it('orders a snapshot after a skim in the same block', () => {
    const s = strat('USDC', 6, MON, 1000);
    const pts = observationPoints(s, [skim('USDC', MON + DAY, 10n, 1100)], [{ block: 1100, timestamp: MON + DAY, yields: { USDC: '0' } }]);
    expect(pts.map((p) => p.kind)).toEqual(['deploy', 'skim', 'snapshot']);
  });
});

describe('computeWeeks', () => {
  it('spreads a single backfill skim over its weeks and marks the last week provisional', () => {
    const s = strat('USDC', 6, MON);
    const { weeks } = computeWeeks({ strategies: [s], skims: [skim('USDC', MON + 3 * WEEK - 1, 300n * E6, 2000)], snapshots: [] });
    expect(weeks.map((w) => w.week)).toEqual(['2026-06-08', '2026-06-15', '2026-06-22']);
    const total = weeks.reduce((a, w) => a + w.usd.USDC, 0);
    expect(total).toBeCloseTo(300, 6);
    expect(weeks[0].usd.USDC).toBeCloseTo((300 * WEEK) / (3 * WEEK - 1), 5); // WEEK / (3 WEEK − 1) of 300
    expect(weeks.map((w) => !!w.provisional)).toEqual([false, false, true]);
    expect(weeks[2].total).toBe(weeks[2].usd.USDC);
  });

  it('snapshot → snapshot accounting with an intermediate skim', () => {
    const s = strat('USDC', 6, MON, 1000);
    const { weeks } = computeWeeks({
      strategies: [s],
      // week 0: snapshot pending 10 at Tue; skim of 25 at Wed (accrual 15 in week 0);
      // week 1: snapshot pending 7 at Wed of week 1 (accrual 7 spread Wed→Wed: 5 days in week 0, 2 in week 1)
      skims: [skim('USDC', MON + 2 * DAY, 25n * E6, 1200)],
      snapshots: [
        { block: 1100, timestamp: MON + DAY, yields: { USDC: (10n * E6).toString() } },
        { block: 1300, timestamp: MON + WEEK + 2 * DAY, yields: { USDC: (7n * E6).toString() } },
      ],
    });
    expect(weeks).toHaveLength(2);
    expect(weeks[0].usd.USDC).toBeCloseTo(10 + 15 + 5, 6);
    expect(weeks[1].usd.USDC).toBeCloseTo(2, 6);
    expect(weeks[1].provisional).toBe(true);
    expect(weeks[0].provisional).toBeUndefined();
  });

  it('clamps a negative week in usd but preserves it in rawUsd', () => {
    const s = strat('USDC', 6, MON, 1000);
    const { weeks } = computeWeeks({
      strategies: [s],
      snapshots: [
        { block: 1100, timestamp: MON + WEEK, yields: { USDC: (40n * E6).toString() } }, // +40 over week 0
        { block: 1200, timestamp: MON + 2 * WEEK, yields: { USDC: (30n * E6).toString() } }, // −10 over week 1
        { block: 1300, timestamp: MON + 2 * WEEK + DAY, yields: { USDC: (31n * E6).toString() } },
      ],
      skims: [],
    });
    expect(weeks[0].usd.USDC).toBeCloseTo(40, 6);
    expect(weeks[1].rawUsd.USDC).toBeCloseTo(-10, 6);
    expect(weeks[1].usd.USDC).toBe(0);
    expect(weeks[1].total).toBe(0);
    expect(weeks[2]).toMatchObject({ provisional: true });
    expect(weeks[2].usd.USDC).toBeCloseTo(1, 6);
  });

  it('handles strategies with different deploy weeks and decimals (USDC 6 vs DOLA 18), gap-free', () => {
    const usdc = strat('USDC', 6, MON, 1000);
    const dola = strat('DOLA', 18, MON + 2 * WEEK, 3000);
    const { weeks } = computeWeeks({
      strategies: [usdc, dola],
      skims: [skim('USDC', MON + WEEK, 7n * E6, 2000), skim('DOLA', MON + 3 * WEEK, 14n * E18, 4000)],
      snapshots: [{ block: 5000, timestamp: MON + 3 * WEEK + DAY, yields: { USDC: (1n * E6).toString(), DOLA: (2n * E18).toString() } }],
    });
    expect(weeks.map((w) => w.week)).toEqual(['2026-06-08', '2026-06-15', '2026-06-22', '2026-06-29']);
    // DOLA did not exist in weeks 0-1: contributes 0.
    expect(weeks[0].usd).toEqual({ USDC: 7, DOLA: 0 });
    expect(weeks[2].usd.DOLA).toBeCloseTo(14, 9);
    // USDC: skim at end of week 0 (pending 0) → snapshot pending 1 at week 3 + 1 day, spread over 15 days.
    const usdcTotal = weeks.reduce((a, w) => a + w.usd.USDC, 0);
    expect(usdcTotal).toBeCloseTo(8, 6);
    const dolaTotal = weeks.reduce((a, w) => a + w.usd.DOLA, 0);
    expect(dolaTotal).toBeCloseTo(16, 9);
    expect(weeks[3].total).toBeCloseTo(weeks[3].usd.USDC + weeks[3].usd.DOLA, 9);
    expect(weeks.filter((w) => w.provisional).map((w) => w.week)).toEqual(['2026-06-29']);
  });

  it('converts native decimals to USD at $1 per unit', () => {
    expect(toUsd(1_500_000n, 6)).toBe(1.5);
    expect(toUsd(15n * 10n ** 17n, 18)).toBe(1.5);
    expect(toUsd(-2n * E18, 18)).toBe(-2);
  });

  it('returns no weeks after the provisional one even if a strategy has no observations yet', () => {
    const s = strat('USDC', 6, MON);
    const { weeks } = computeWeeks({ strategies: [s], skims: [], snapshots: [] });
    expect(weeks).toEqual([{ week: '2026-06-08', usd: { USDC: 0 }, rawUsd: { USDC: 0 }, total: 0, provisional: true }]);
  });
});
