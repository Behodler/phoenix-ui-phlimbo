import { useQuery } from '@tanstack/react-query';

/**
 * Root-relative so it resolves on every host CloudFront serves the UI from. Under `yarn dev`
 * the vite proxy forwards it to the live mainnet file (see docs/TVL_DATA.md). The file is
 * written only by the phusd-tvl-snapshot Lambda (lambda-tvl/).
 */
export const TVL_URL = '/tvl.json';

export const TVL_QUERY_KEY = ['tvl'] as const;

/** The only schema version this UI understands (lambda-tvl/README.md). */
export const TVL_VERSION = 1;

export const TVL_CATEGORIES = ['minting', 'stableStaker', 'staking', 'phoenixPools', 'tokenPol'] as const;
export type TvlCategoryKey = (typeof TVL_CATEGORIES)[number];

export interface TvlPoolEntry {
  usd: number;
  protocolOwnedShare: number;
  tokens?: Record<string, number>;
  weth?: number;
}

export interface TvlCategory {
  usd: number;
  tokens?: Record<string, number>;
  protocolOwnedUsd?: number;
  pools?: Record<string, TvlPoolEntry>;
}

/** One UTC day. All money is USD; token amounts are human units. */
export interface TvlDay {
  date: string;
  block: number;
  timestamp: number;
  prices: { phUSD: number; antimatter: number; sUSDS: number; eth: number };
  categories: Record<TvlCategoryKey, TvlCategory>;
  totals: { headline: number; defillamaComparable: number; protocolOwned: number };
  /** Reads that failed on a backfilled day and were counted as 0. */
  partial?: string[];
}

export interface TvlDoc {
  version: 1;
  chainId: number;
  generatedAt: string;
  days: TvlDay[];
  /** DefiLlama's own default TVL series, fetched by the Lambda (never by the browser). */
  defillama: { date: string; usd: number }[];
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isDay = (d: unknown): d is TvlDay =>
  isRecord(d) &&
  typeof d.date === 'string' &&
  isRecord(d.totals) &&
  typeof d.totals.headline === 'number' &&
  isRecord(d.categories) &&
  TVL_CATEGORIES.every((k) => isRecord((d.categories as Record<string, unknown>)[k]));

/**
 * Accepts a parsed document only if it is schema v1 with the expected shape. Malformed days
 * are dropped rather than rendered half-understood; a wrong version is `null`.
 */
export function parseTvl(json: unknown): TvlDoc | null {
  if (!isRecord(json) || json.version !== TVL_VERSION) return null;
  if (!Array.isArray(json.days)) return null;
  const days = json.days.filter(isDay);
  const defillama = Array.isArray(json.defillama)
    ? json.defillama.filter(
        (p): p is { date: string; usd: number } => isRecord(p) && typeof p.date === 'string' && typeof p.usd === 'number',
      )
    : [];
  return {
    version: 1,
    chainId: typeof json.chainId === 'number' ? json.chainId : 1,
    generatedAt: typeof json.generatedAt === 'string' ? json.generatedAt : '',
    days,
    defillama,
  };
}

export async function fetchTvl(): Promise<TvlDoc | null> {
  const response = await fetch(TVL_URL, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`tvl.json returned ${response.status}: ${response.statusText}`);
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return null;
  }
  return parseTvl(json);
}

export interface UseTvlResult {
  tvl: TvlDoc | null;
  isLoading: boolean;
  /** True once the fetch has settled without a usable v1 document. */
  isUnavailable: boolean;
}

/**
 * Phoenix TVL history from the static `tvl.json`. Chain-independent and wallet-free: it is
 * always mainnet data. The file changes twice a day and is cached for 5 min.
 */
export function useTvl(): UseTvlResult {
  const { data, isLoading, isError } = useQuery({
    queryKey: TVL_QUERY_KEY,
    queryFn: fetchTvl,
    staleTime: 5 * 60 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
  });
  const tvl = isError ? null : (data ?? null);
  return { tvl, isLoading, isUnavailable: !isLoading && tvl === null };
}

export default useTvl;
