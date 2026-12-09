import type { YieldDoc } from '../../../hooks/useYield';

/** Monday UTC `n` weeks after 14 Sep 2026. */
const mondayAfter = (n: number) => new Date(Date.UTC(2026, 8, 14) + n * 7 * 86_400_000).toISOString().slice(0, 10);

/**
 * Test fixture: 12 weeks of `yield.json` (v1) from 14 Sep to 30 Nov 2026. USDC and USDe run
 * throughout, DOLA starts in week 5, and the last week is provisional (still accruing).
 */
export const yieldTestDoc = (): YieldDoc => ({
  version: 1,
  chainId: 1,
  generatedAt: '2026-12-02T08:00:00Z',
  strategies: [
    { key: 'USDC', label: 'USDC (autoUSD)', token: 'USDC', retiredAt: null },
    { key: 'USDe', label: 'USDe (sUSDe)', token: 'USDe', retiredAt: null },
    { key: 'DOLA', label: 'DOLA (sDOLA)', token: 'DOLA', retiredAt: null },
  ],
  weeks: Array.from({ length: 12 }, (_, i) => {
    const usd = { USDC: 40 + i * 3, USDe: 20 + i, DOLA: i >= 4 ? 10 + i * 2 : 0 };
    return {
      week: mondayAfter(i),
      usd,
      total: usd.USDC + usd.USDe + usd.DOLA,
      provisional: i === 11,
    };
  }),
});
