import { afterEach, describe, expect, it } from 'vitest';
import {
  WHATS_NEW_ACKED_KEY,
  WHATS_NEW_SNOOZED_KEY,
  addAcked,
  isInternalHref,
  parsePublishedAt,
  parseWhatsNew,
  readAcked,
  readSnoozed,
  visibleItems,
  writeSnoozed,
  type WhatsNewItem,
} from './whatsNewLogic';

const NOW = Date.UTC(2026, 11, 14); // 2026-12-14T00:00:00Z
const DAY = 86_400_000;

const valid = {
  id: 'bitcoin-buildup-usdc',
  title: 'Bitcoin Buildup NFT now sells for USDC',
  body: 'Pay with USDC.',
  cta: { label: 'Buy with USDC', href: '/nft' },
  publishedAt: '2026-12-01',
  maxAgeDays: 60,
};

const item = (overrides: Partial<WhatsNewItem> = {}): WhatsNewItem => ({
  id: 'a',
  title: 't',
  body: 'b',
  publishedAt: '2026-12-01',
  maxAgeDays: 60,
  ...overrides,
});

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('parseWhatsNew', () => {
  it('parses a valid item, including its CTA', () => {
    expect(parseWhatsNew([valid])).toEqual([valid]);
  });

  it('keeps an item without a CTA', () => {
    const noCta: Record<string, unknown> = { ...valid };
    delete noCta.cta;
    expect(parseWhatsNew([noCta])).toEqual([noCta]);
  });

  it('returns [] for non-array input', () => {
    for (const raw of [null, undefined, {}, 'x', 42, { items: [valid] }]) {
      expect(parseWhatsNew(raw)).toEqual([]);
    }
  });

  it('drops malformed items', () => {
    const bad = [
      null,
      'string',
      { ...valid, id: '' },
      { ...valid, id: '   ' },
      { ...valid, id: 7 },
      { ...valid, title: '' },
      { ...valid, body: undefined },
      { ...valid, publishedAt: 'not a date' },
      { ...valid, publishedAt: '2026-02-30' },
      { ...valid, publishedAt: '12/01/2026' },
      { ...valid, maxAgeDays: 0 },
      { ...valid, maxAgeDays: -5 },
      { ...valid, maxAgeDays: 1.5 },
      { ...valid, maxAgeDays: '60' },
    ];
    expect(parseWhatsNew(bad)).toEqual([]);
  });

  it('drops an item whose id duplicates an earlier one', () => {
    const second = { ...valid, title: 'Duplicate' };
    const out = parseWhatsNew([valid, second, { ...valid, id: 'other' }]);
    expect(out.map((i) => i.id)).toEqual(['bitcoin-buildup-usdc', 'other']);
    expect(out[0].title).toBe(valid.title);
  });

  it('keeps the item but drops a CTA with an external href', () => {
    for (const href of ['https://x', '//x', 'javascript:alert(1)', '']) {
      const [parsed] = parseWhatsNew([{ ...valid, cta: { label: 'Go', href } }]);
      expect(parsed.id).toBe(valid.id);
      expect(parsed.cta).toBeUndefined();
    }
  });

  it('drops a CTA with an empty label', () => {
    const [parsed] = parseWhatsNew([{ ...valid, cta: { label: '', href: '/nft' } }]);
    expect(parsed.cta).toBeUndefined();
  });
});

describe('isInternalHref', () => {
  it('accepts in-app paths', () => {
    expect(isInternalHref('/nft')).toBe(true);
    expect(isInternalHref('/staking')).toBe(true);
    expect(isInternalHref('/')).toBe(true);
  });

  it('rejects external, protocol-relative, scheme and empty hrefs', () => {
    for (const href of ['https://x', 'http://x', '//x', 'javascript:alert(1)', '', 'nft', '/\\evil.com', '/a:b', undefined, null, 5]) {
      expect(isInternalHref(href)).toBe(false);
    }
  });
});

describe('visibleItems', () => {
  it('shows an item exactly at the age limit and hides one over it', () => {
    const atLimit = item({ id: 'at', publishedAt: '2026-10-15', maxAgeDays: 60 }); // 60 days old
    const over = item({ id: 'over', publishedAt: '2026-10-14', maxAgeDays: 60 }); // 61 days old
    expect(Math.floor((NOW - parsePublishedAt('2026-10-15')) / DAY)).toBe(60);
    expect(visibleItems([atLimit, over], [], NOW).map((i) => i.id)).toEqual(['at']);
  });

  it('counts whole days, so late on the last day is still shown', () => {
    const it60 = item({ publishedAt: '2026-10-15', maxAgeDays: 60 });
    expect(visibleItems([it60], [], NOW + DAY - 1)).toHaveLength(1);
    expect(visibleItems([it60], [], NOW + DAY)).toHaveLength(0);
  });

  it('hides a future-dated item until its date', () => {
    const future = item({ publishedAt: '2026-12-15' });
    expect(visibleItems([future], [], NOW)).toHaveLength(0);
    expect(visibleItems([future], [], NOW + DAY)).toHaveLength(1);
  });

  it('shows an item published today', () => {
    expect(visibleItems([item({ publishedAt: '2026-12-14' })], [], NOW)).toHaveLength(1);
  });

  it('hides acknowledged items', () => {
    const items = [item({ id: 'a' }), item({ id: 'b' })];
    expect(visibleItems(items, ['a'], NOW).map((i) => i.id)).toEqual(['b']);
  });
});

describe('storage helpers', () => {
  it('reads [] when nothing is stored', () => {
    expect(readAcked()).toEqual([]);
  });

  it('treats corrupt localStorage as []', () => {
    localStorage.setItem(WHATS_NEW_ACKED_KEY, '{not json');
    expect(readAcked()).toEqual([]);
    localStorage.setItem(WHATS_NEW_ACKED_KEY, '{"a":1}');
    expect(readAcked()).toEqual([]);
    localStorage.setItem(WHATS_NEW_ACKED_KEY, '["a", 3, null, "b"]');
    expect(readAcked()).toEqual(['a', 'b']);
  });

  it('addAcked merges without duplicates and keeps stale ids', () => {
    localStorage.setItem(WHATS_NEW_ACKED_KEY, JSON.stringify(['old-removed-item']));
    expect(addAcked(['a', 'a'])).toEqual(['old-removed-item', 'a']);
    expect(JSON.parse(localStorage.getItem(WHATS_NEW_ACKED_KEY)!)).toEqual(['old-removed-item', 'a']);
  });

  it('round-trips the snooze flag in sessionStorage', () => {
    expect(readSnoozed()).toBe(false);
    writeSnoozed(true);
    expect(sessionStorage.getItem(WHATS_NEW_SNOOZED_KEY)).toBe('1');
    expect(readSnoozed()).toBe(true);
    writeSnoozed(false);
    expect(readSnoozed()).toBe(false);
  });
});
