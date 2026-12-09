import { useQuery } from '@tanstack/react-query';

/**
 * Root-relative so it resolves on every host CloudFront serves the UI from. Under `yarn dev`
 * the vite proxy forwards it to the live mainnet file (see docs/YIELD_DATA.md). The file is
 * written only by the phusd-yield-indexer Lambda (lambda-yield/).
 */
export const YIELD_URL = '/yield.json';

export const YIELD_QUERY_KEY = ['yield'] as const;

/** The only schema version this UI understands (lambda-yield/README.md). */
export const YIELD_VERSION = 1;

/** One yield strategy, in the stacking order the Lambda lists them (bottom first). */
export interface YieldStrategy {
  key: string;
  label: string;
  token: string;
  retiredAt: string | null;
}

/** One week (Monday UTC) of gross yield, in USD per strategy key. */
export interface YieldWeek {
  week: string;
  usd: Record<string, number>;
  total: number;
  /** True only for the current week, which is still accruing. */
  provisional: boolean;
}

/** The part of `yield.json` the UI reads; `rawUsd`, `skims`, `snapshots` and `cursors` are ignored. */
export interface YieldDoc {
  version: 1;
  chainId: number;
  generatedAt: string;
  strategies: YieldStrategy[];
  weeks: YieldWeek[];
}

const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const isStrategy = (s: unknown): s is Record<string, unknown> & { key: string } =>
  isRecord(s) && typeof s.key === 'string' && s.key.length > 0;

const isWeek = (w: unknown): w is Record<string, unknown> & { week: string; usd: Record<string, number>; total: number } =>
  isRecord(w) &&
  typeof w.week === 'string' &&
  WEEK_RE.test(w.week) &&
  isRecord(w.usd) &&
  Object.values(w.usd).every(isFiniteNumber) &&
  isFiniteNumber(w.total);

/** Strategy keys in stacking order, then any key that appears in a week but not in `strategies`. */
export function yieldSeriesKeys(doc: Pick<YieldDoc, 'strategies' | 'weeks'>): string[] {
  const keys = doc.strategies.map((s) => s.key);
  for (const w of doc.weeks) {
    for (const k of Object.keys(w.usd)) if (!keys.includes(k)) keys.push(k);
  }
  return keys;
}

/**
 * Accepts a parsed document only if it is schema v1 with the expected shape. Malformed weeks
 * are dropped rather than rendered half-understood; a wrong version is `null`. Each week's
 * total is recomputed from its per-strategy values and replaces the stored one when they differ
 * by more than a cent, so the top edge of the stack always equals the total shown.
 */
export function parseYield(json: unknown): YieldDoc | null {
  if (!isRecord(json) || json.version !== YIELD_VERSION) return null;
  if (!Array.isArray(json.weeks) || !Array.isArray(json.strategies)) return null;
  const strategies: YieldStrategy[] = json.strategies.filter(isStrategy).map((s) => ({
    key: s.key,
    label: typeof s.label === 'string' && s.label ? s.label : s.key,
    token: typeof s.token === 'string' ? s.token : s.key,
    retiredAt: typeof s.retiredAt === 'string' ? s.retiredAt : null,
  }));
  const weeks: YieldWeek[] = json.weeks.filter(isWeek).map((w) => {
    const usd = { ...w.usd };
    const sum = Object.values(usd).reduce((a, b) => a + b, 0);
    return {
      week: w.week,
      usd,
      total: Math.abs(sum - w.total) > 0.01 ? sum : w.total,
      provisional: w.provisional === true,
    };
  });
  return {
    version: 1,
    chainId: isFiniteNumber(json.chainId) ? json.chainId : 1,
    generatedAt: typeof json.generatedAt === 'string' ? json.generatedAt : '',
    strategies,
    weeks,
  };
}

export async function fetchYield(): Promise<YieldDoc | null> {
  const response = await fetch(YIELD_URL, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`yield.json returned ${response.status}: ${response.statusText}`);
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return null;
  }
  return parseYield(json);
}

export interface UseYieldResult {
  data: YieldDoc | null;
  isLoading: boolean;
  /** True once the fetch has settled without a usable v1 document. */
  isUnavailable: boolean;
}

/**
 * Weekly gross yield of the protocol's yield strategies, from the static `yield.json`.
 * Chain-independent and wallet-free: it is always mainnet data. Cached for 5 min.
 */
export function useYield(): UseYieldResult {
  const { data, isLoading, isError } = useQuery({
    queryKey: YIELD_QUERY_KEY,
    queryFn: fetchYield,
    staleTime: 5 * 60 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
  });
  const doc = isError ? null : (data ?? null);
  return { data: doc, isLoading, isUnavailable: !isLoading && doc === null };
}

export default useYield;
