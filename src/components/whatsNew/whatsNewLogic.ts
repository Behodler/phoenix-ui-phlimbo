import { log } from '../../utils/logger';

/**
 * Pure logic for the "What's new" announcements card. The data comes from the S3-hosted
 * `/whats-new.json` (see docs/WHATS_NEW.md); nothing here touches the network or a wallet.
 */

export interface WhatsNewCta {
  label: string;
  href: string;
}

export interface WhatsNewItem {
  id: string;
  title: string;
  body: string;
  /** Present only when the source href passed `isInternalHref`. */
  cta?: WhatsNewCta;
  /** ISO date, `YYYY-MM-DD`. */
  publishedAt: string;
  maxAgeDays: number;
}

/** localStorage: JSON array of acknowledged item ids. Permanent. */
export const WHATS_NEW_ACKED_KEY = 'phoenix-whats-new-acked';
/** sessionStorage: '1' while the card is snoozed for the current visit. */
export const WHATS_NEW_SNOOZED_KEY = 'phoenix-whats-new-snoozed';
/** Read-only: the DisclaimerModal's own key. The card waits until it is 'true'. */
export const DISCLAIMER_ACKNOWLEDGED_KEY = 'phlimbo-disclaimer-acknowledged';

const DAY_MS = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const nonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/**
 * Parses `YYYY-MM-DD` (optionally a full ISO timestamp) as UTC. Returns NaN for anything that
 * is not a real calendar date, so `2026-02-30` is rejected rather than rolled over.
 */
export function parsePublishedAt(publishedAt: string): number {
  const m = ISO_DATE.exec(publishedAt);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const t = Date.UTC(y, mo - 1, d);
    const back = new Date(t);
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return NaN;
    return t;
  }
  // A full ISO timestamp is tolerated; bare non-ISO strings are not.
  if (!/^\d{4}-\d{2}-\d{2}T/.test(publishedAt)) return NaN;
  return Date.parse(publishedAt);
}

/**
 * True only for an in-app path: starts with a single `/`, is not protocol-relative (`//`),
 * and contains no `:` (so no `javascript:`, `https:`, `data:` …). Backslashes are rejected
 * too, since browsers treat `/\evil` like `//evil`.
 */
export function isInternalHref(href: unknown): href is string {
  if (typeof href !== 'string') return false;
  if (!href.startsWith('/')) return false;
  if (href.startsWith('//')) return false;
  if (href.includes(':')) return false;
  if (href.includes('\\')) return false;
  if (/\s/.test(href)) return false;
  return true;
}

/**
 * Validates the raw JSON. Malformed items and duplicate ids (after the first) are dropped; a
 * CTA whose href is not internal is dropped while the item itself is kept. Never throws.
 */
export function parseWhatsNew(raw: unknown): WhatsNewItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: WhatsNewItem[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const { id, title, body, publishedAt, maxAgeDays, cta } = entry;
    if (!nonEmptyString(id) || !nonEmptyString(title) || !nonEmptyString(body)) continue;
    if (typeof publishedAt !== 'string' || Number.isNaN(parsePublishedAt(publishedAt))) continue;
    if (typeof maxAgeDays !== 'number' || !Number.isInteger(maxAgeDays) || maxAgeDays <= 0) continue;
    if (seen.has(id)) continue;
    seen.add(id);

    const item: WhatsNewItem = { id, title, body, publishedAt, maxAgeDays };
    if (isRecord(cta) && nonEmptyString(cta.label) && isInternalHref(cta.href)) {
      item.cta = { label: cta.label, href: cta.href };
    }
    out.push(item);
  }
  return out;
}

/**
 * Items to show: not acknowledged, published (not future-dated), and no older than
 * `maxAgeDays` whole days. `now` is injectable for tests.
 */
export function visibleItems(
  items: readonly WhatsNewItem[],
  acked: readonly string[],
  now: number = Date.now(),
): WhatsNewItem[] {
  const ackedSet = new Set(acked);
  return items.filter((item) => {
    if (ackedSet.has(item.id)) return false;
    const published = parsePublishedAt(item.publishedAt);
    if (Number.isNaN(published)) return false;
    if (published > now) return false;
    const ageDays = Math.floor((now - published) / DAY_MS);
    return ageDays <= item.maxAgeDays;
  });
}

// ---------------------------------------------------------------------------
// Storage helpers. Every read and write is guarded: private browsing or a full quota must
// never break the page, and a corrupt value reads as "nothing stored".
// ---------------------------------------------------------------------------

export function readAcked(): string[] {
  try {
    const stored = localStorage.getItem(WHATS_NEW_ACKED_KEY);
    if (stored === null) return [];
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === 'string');
  } catch (error) {
    log.warn('Unable to read acknowledged whats-new items from localStorage:', error);
    return [];
  }
}

export function writeAcked(ids: readonly string[]): void {
  try {
    localStorage.setItem(WHATS_NEW_ACKED_KEY, JSON.stringify(ids));
  } catch (error) {
    log.warn('Unable to save acknowledged whats-new items to localStorage:', error);
  }
}

/** Adds ids to the stored list (never removes: stale ids are harmless). Returns the new list. */
export function addAcked(ids: readonly string[]): string[] {
  const current = readAcked();
  const merged = Array.from(new Set([...current, ...ids]));
  writeAcked(merged);
  return merged;
}

export function readSnoozed(): boolean {
  try {
    return sessionStorage.getItem(WHATS_NEW_SNOOZED_KEY) === '1';
  } catch (error) {
    log.warn('Unable to read whats-new snooze from sessionStorage:', error);
    return false;
  }
}

export function writeSnoozed(snoozed: boolean): void {
  try {
    if (snoozed) sessionStorage.setItem(WHATS_NEW_SNOOZED_KEY, '1');
    else sessionStorage.removeItem(WHATS_NEW_SNOOZED_KEY);
  } catch (error) {
    log.warn('Unable to save whats-new snooze to sessionStorage:', error);
  }
}

export function readDisclaimerAcknowledged(): boolean {
  try {
    return localStorage.getItem(DISCLAIMER_ACKNOWLEDGED_KEY) === 'true';
  } catch (error) {
    log.warn('Unable to read disclaimer acknowledgement for whats-new:', error);
    return false;
  }
}
