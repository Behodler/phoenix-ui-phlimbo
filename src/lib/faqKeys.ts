import type { Tab } from '../types/vault';
import { PATH_TO_TAB } from './tabRoutes';

// Single source of truth for which FAQ group (a key in /faq-data.json, reviewed in
// docs/faq-data.seed.json) belongs to which VaultPage tab. VaultPage derives the FAQ
// shown from the active tab, so the FAQ always follows the tab, whether the tab came from
// a click, an initial load, a deep link or browser back/forward.
// Tabs without an entry (Testnet Faucet, Admin) show no FAQ.
export const TAB_TO_FAQ_KEY: Partial<Record<Tab, string>> = {
  Mint: 'MintTab',
  'Yield Funnel': 'YieldFunnelTab',
  Stake: 'StakeTab',
  Market: 'MarketTab',
  NFT: 'NFTTab',
  Forge: 'ForgeTab',
  Stats: 'StatsTab',
};

/** FAQ key for a tab, or undefined when the tab has no FAQ. */
export function getFaqKeyForTab(tab: Tab): string | undefined {
  return TAB_TO_FAQ_KEY[tab];
}

/**
 * FAQ key for a URL path, mirroring VaultPage's initial tab derivation
 * (PATH_TO_TAB, falling back to Mint for "/" and unknown paths).
 */
export function getFaqKeyForPath(pathname: string): string | undefined {
  return getFaqKeyForTab(PATH_TO_TAB[pathname] ?? 'Mint');
}

/**
 * Human-readable name for an FAQ key, for the FAQ panel subtitle: the tab it belongs to
 * (e.g. "YieldFunnelTab" → "Yield Funnel"). Keys with no tab (e.g. "SafetyTab") fall back
 * to the key with a trailing "Tab" removed and words split ("SafetyTab" → "Safety").
 */
export function getFaqKeyLabel(key: string): string {
  const tab = (Object.keys(TAB_TO_FAQ_KEY) as Tab[]).find((t) => TAB_TO_FAQ_KEY[t] === key);
  if (tab) return tab;
  return key
    .replace(/Tab$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim() || key;
}
