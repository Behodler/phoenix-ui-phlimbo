import type { TvlCategoryKey } from '../../../hooks/useTvl';
import type { Tab } from '../../../types/vault';

/** Where a category's button goes: a tab, and the part of it that should be open on arrival. */
export interface StatsDestination {
  tab: Tab;
  /** `stable-pools` opens a Stable Staker pool, `liquidity` the Market's Liquidity mode. */
  section?: 'stable-pools' | 'liquidity';
}

/** The action that adds to each category, so a visitor can go from a figure to doing it. */
export const CATEGORY_ACTIONS: Record<TvlCategoryKey, { label: string; to: StatsDestination }> = {
  minting: { label: 'Mint phUSD', to: { tab: 'Mint' } },
  stableStaker: { label: 'Stake for Antimatter', to: { tab: 'Stake', section: 'stable-pools' } },
  staking: { label: 'Stake phUSD', to: { tab: 'Stake' } },
  phoenixPools: { label: 'Add liquidity', to: { tab: 'Market', section: 'liquidity' } },
  tokenPol: { label: 'Mint an NFT', to: { tab: 'NFT' } },
};
