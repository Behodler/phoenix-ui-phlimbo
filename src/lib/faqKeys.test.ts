import { describe, it, expect } from 'vitest';
import seedRaw from '../../docs/faq-data.seed.json?raw';
import type { FAQData, Tab } from '../types/vault';
import { PATH_TO_TAB } from './tabRoutes';
import { TAB_TO_FAQ_KEY, getFaqKeyForTab, getFaqKeyForPath, getFaqKeyLabel } from './faqKeys';

const seed = JSON.parse(seedRaw) as Record<string, FAQData>;

describe('TAB_TO_FAQ_KEY ↔ docs/faq-data.seed.json', () => {
  it('every FAQ key a tab maps to has a group in the seed', () => {
    const seedKeys = new Set(Object.keys(seed));
    for (const [tab, key] of Object.entries(TAB_TO_FAQ_KEY)) {
      expect(seedKeys.has(key!), `tab "${tab}" maps to "${key}", which the seed lacks`).toBe(true);
      expect(seed[key!].items.length, `seed group "${key}" is empty`).toBeGreaterThan(0);
    }
  });

  it('maps Stake → StakeTab and Stats → StatsTab, and leaves Admin and Testnet Faucet unmapped', () => {
    expect(getFaqKeyForTab('Stake')).toBe('StakeTab');
    expect(getFaqKeyForTab('Stats')).toBe('StatsTab');
    expect(getFaqKeyForTab('Admin')).toBeUndefined();
    expect(getFaqKeyForTab('Testnet Faucet')).toBeUndefined();
  });
});

describe('getFaqKeyForPath (route → FAQ key, deep-link case)', () => {
  it.each([
    ['/', 'MintTab'],
    ['/nft', 'NFTTab'],
    ['/forge', 'ForgeTab'],
    ['/staking', 'StakeTab'],
    ['/stake', 'StakeTab'],
    ['/stake-v3', 'StakeTab'],
    ['/stats', 'StatsTab'],
    ['/no-such-route', 'MintTab'],
  ])('%s → %s', (path, key) => {
    expect(getFaqKeyForPath(path)).toBe(key);
  });

  it('every deep-linkable path resolves to a seeded FAQ group', () => {
    for (const path of Object.keys(PATH_TO_TAB)) {
      const key = getFaqKeyForPath(path);
      expect(key, `path ${path}`).toBeDefined();
      expect(seed[key!], `path ${path} → ${key}`).toBeDefined();
    }
  });
});

describe('getFaqKeyLabel', () => {
  it.each([
    ['YieldFunnelTab', 'Yield Funnel'],
    ['MintTab', 'Mint'],
    ['NFTTab', 'NFT'],
    ['StakeTab', 'Stake'],
    ['SafetyTab', 'Safety'],
  ])('%s → %s', (key, label) => {
    expect(getFaqKeyLabel(key)).toBe(label);
  });

  it('never shows a raw key for a mapped tab', () => {
    for (const tab of Object.keys(TAB_TO_FAQ_KEY) as Tab[]) {
      expect(getFaqKeyLabel(TAB_TO_FAQ_KEY[tab]!)).toBe(tab);
    }
  });
});
