import { describe, it, expect } from 'vitest';
import seedRaw from '../../docs/faq-data.seed.json?raw';
import type { FAQData } from '../types/vault';

/**
 * Content guard for the FAQ seed (story 112).
 *
 * `docs/faq-data.seed.json` is the reviewed source for the live `/faq-data.json`
 * (published by hand, see docs/FAQ_DATA_EXTERNALIZATION.md). This test fails CI on the
 * classes of drift that reached production before: burn-to-claim copy (claiming has
 * been gate-free since 2026-11-09), Balancer (shut down 2026-10-30), the word "pot",
 * and the misspellings pxUSD / PhUSD.
 *
 * Scope: the seed JSON only. Non-FAQ UI copy is out of scope here.
 */

const REQUIRED_KEYS = ['MintTab', 'YieldFunnelTab', 'MarketTab', 'NFTTab', 'ForgeTab', 'StakeTab'];

/** One banned pattern, with the reason it is banned. */
interface BannedPattern {
  name: string;
  re: RegExp;
}

// Burn-to-claim patterns are scoped to one sentence ([^.?!]*) so that a Bonfire burn and an
// unrelated mention of claiming in the next sentence never combine into a false positive.
const S = '[^.?!]*';

const BANNED_PATTERNS: BannedPattern[] = [
  { name: 'Balancer (shut down; the market is Uniswap V2)', re: /balancer/i },
  { name: 'the word "pot"', re: /\bpot\b/i },
  { name: 'pxUSD (a different token)', re: /pxusd/i },
  { name: 'PhUSD (write phUSD)', re: /\bPhUSD\b/ },
  { name: '"Yield Funnel NFT" (no such NFT)', re: /yield funnel nfts?/i },
  { name: '"claim NFT" / "claim ticket"', re: /\bclaim (nfts?|tickets?)\b/i },
  {
    name: 'burn an NFT ... claim',
    re: new RegExp(`\\bburn(s|ed|ing)?\\s+(one|an|a|1|your)\\s+(\\w+\\s+)?nfts?\\b${S}\\bclaim`, 'i'),
  },
  {
    name: 'claim ... burn an NFT',
    re: new RegExp(`\\bclaim${S}\\bburn(s|ed|ing)?\\s+(one|an|a|1|your)\\s+(\\w+\\s+)?nfts?\\b`, 'i'),
  },
  {
    name: 'NFT is burned/consumed ... claim',
    re: new RegExp(`\\bnfts?\\b${S}\\b(is|are|gets?|will be)\\s+(burned|burnt|consumed)\\b${S}\\bclaim`, 'i'),
  },
  {
    // Negative lookbehind keeps "You do not need an NFT to claim" legal.
    name: 'need/require an NFT to claim',
    re: new RegExp(`(?<!(not|n't|no)\\s)\\b(need|needs|require|requires)\\s+(an?|one|1)\\s+(\\w+\\s+)?nfts?\\b${S}\\bclaim`, 'i'),
  },
  { name: 'NFT after I claim', re: new RegExp(`\\bnfts?\\b${S}\\bafter (i|you) claim`, 'i') },
  { name: 'claim limited to NFT holders', re: new RegExp(`\\bclaim${S}\\bholders? of${S}\\bnfts?\\b`, 'i') },
  { name: 'NFT entitles a claim', re: new RegExp(`\\bentitles?\\b${S}\\bclaim`, 'i') },
];

/** Names of the banned patterns `text` trips. */
function bannedMatches(text: string): string[] {
  return BANNED_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.name);
}

const seed = JSON.parse(seedRaw) as Record<string, FAQData>;

describe('FAQ seed: shape', () => {
  it('is an object keyed by componentName, each value a FAQData', () => {
    expect(typeof seed).toBe('object');
    expect(Array.isArray(seed)).toBe(false);
    const entries = Object.entries(seed);
    expect(entries.length).toBeGreaterThan(0);
    for (const [key, group] of entries) {
      expect(group.componentName).toBe(key);
      expect(Array.isArray(group.items)).toBe(true);
      expect(group.items.length).toBeGreaterThan(0);
      for (const item of group.items) {
        expect(Object.keys(item).sort()).toEqual(['body', 'title']);
        expect(typeof item.title).toBe('string');
        expect(typeof item.body).toBe('string');
        expect(item.title.trim()).not.toBe('');
        expect(item.body.trim()).not.toBe('');
      }
    }
  });

  it('has unique componentNames and every required key', () => {
    const names = Object.values(seed).map((g) => g.componentName);
    expect(new Set(names).size).toBe(names.length);
    for (const key of REQUIRED_KEYS) expect(names).toContain(key);
  });

  it('no longer carries the unreachable DepositTab / WithdrawTab groups', () => {
    expect(seed).not.toHaveProperty('DepositTab');
    expect(seed).not.toHaveProperty('WithdrawTab');
  });

  it('has no duplicate titles within a group', () => {
    for (const group of Object.values(seed)) {
      const titles = group.items.map((i) => i.title);
      expect(new Set(titles).size).toBe(titles.length);
    }
  });
});

describe('FAQ seed: banned copy', () => {
  const items = Object.values(seed).flatMap((g) =>
    g.items.map((i) => ({ where: `${g.componentName}: ${i.title}`, item: i })),
  );

  it.each(items)('$where', ({ item }) => {
    expect(bannedMatches(item.title)).toEqual([]);
    expect(bannedMatches(item.body)).toEqual([]);
    expect(bannedMatches(`${item.title} ${item.body}`)).toEqual([]);
  });
});

describe('banned-pattern fixtures', () => {
  // Copy that was live before story 112. Every line must be caught.
  const mustFail = [
    'Each yield claim requires burning one NFT.',
    'Exactly one NFT is burned each time you claim.',
    'It is burned. One NFT is consumed per claim.',
    'Why do I need an NFT to claim yield?',
    'Why do I need an NFT to claim?',
    'Where do I get a claim NFT?',
    'What happens to my NFT after I claim?',
    'The Yield Funnel claim button can only be called by holders of an NFT listed here.',
    'Each one entitles you to exactly one yield claim.',
    'The NFT acts as your claim ticket.',
    'Anyone can invoke the yield funnel contract if they have the required USDC and a Yield Funnel NFT.',
    'The Yield Funnel currently burns one NFT per claim.',
    'You must burn an NFT to claim.',
    'Burning a claim NFT releases the yield.',
    'Yes, phUSD trades on Balancer.',
    'Is the Bonfire pot shared?',
    'PhUSD has a number of incentives drawing the price back up.',
    'Mint pxUSD here.',
  ];

  // Correct copy, including the voluntary Bonfire burn. None of it may be caught.
  const mustPass = [
    'Burn any one NFT, of any type, for Antimatter.',
    'Burn an NFT in the Forge Bonfire for Antimatter.',
    'An NFT is burned in the Bonfire. The first burner takes everything that has built up.',
    'Burn an NFT in the Bonfire for Antimatter. Claiming from the Yield Funnel needs no NFT.',
    'You do not need an NFT to claim from the Yield Funnel.',
    'Anyone can press it. No NFT is needed and nothing is burned.',
    'Locking burns one NFT up front, and each further free NFT you mint uses one more from your lock.',
    'phUSD trades against sUSDS on Uniswap V2.',
    'The phUSD farm pays a stream of phUSD.',
    'Each Phoenix NFT has its own price, and potential buyers can trade it.',
  ];

  it.each(mustFail)('catches: %s', (text) => {
    expect(bannedMatches(text).length).toBeGreaterThan(0);
  });

  it.each(mustPass)('allows: %s', (text) => {
    expect(bannedMatches(text)).toEqual([]);
  });
});
