import type { TvlDay } from '../../../hooks/useTvl';

/** Test helper: a TvlDay with the five category values in TVL_CATEGORIES order. */
export const day = (date: string, usd: [number, number, number, number, number]): TvlDay => ({
  date,
  block: 1,
  timestamp: 0,
  prices: { phUSD: 0.87, antimatter: 0.98, sUSDS: 1.11, eth: 1650 },
  categories: {
    minting: { usd: usd[0] },
    stableStaker: { usd: usd[1] },
    staking: { usd: usd[2] },
    phoenixPools: { usd: usd[3] },
    tokenPol: { usd: usd[4] },
  },
  totals: { headline: usd.reduce((a, b) => a + b, 0), defillamaComparable: usd[0] + usd[1], protocolOwned: 0 },
});
