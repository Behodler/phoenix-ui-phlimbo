import { useReadContract } from 'wagmi';
import { erc4626Abi, type Address } from 'viem';
import { useContractAddresses } from '../contexts/ContractAddressContext';
import { liveAddress } from '../lib/liveAddress';
import { uniV2PairAbi } from '../lib/uniboostPoolMath';
import { phPrice } from '../lib/uniV2Math';

/** Matched to block time, like every other on-chain heartbeat in the app. */
const REFETCH_MS = 12_000;
const ONE = 10n ** 18n;

export interface UsePhusdPriceResult {
  price: number | null;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
}

/**
 * phUSD price in USD, read from the phUSD/sUSDS Uniswap V2 pair (`PhusdSusdsPair`).
 *
 * This replaced the Balancer V3 50/50 pool read after Balancer shut down on
 * 2026-10-30. It is the same spot formula the Market tab ticker uses
 * (`uniV2Math.phPrice`):
 *
 * 1. `getReserves()` + `token0()` on the pair, oriented so phUSD and sUSDS are known.
 * 2. sUSDS reserve / phUSD reserve gives the phUSD price in sUSDS.
 * 3. Multiply by sUSDS → USD from `SUSDS.convertToAssets(1e18)` (USDS counted at $1).
 *
 * `price` is `null` while loading, when the pair or token address is a zero
 * placeholder, or when either reserve is empty. Callers that gate on the price
 * (annihilation) must treat `null` as unknown, never clamp it to 1.
 */
export function usePhusdPrice(): UsePhusdPriceResult {
  const { addresses } = useContractAddresses();
  const pair = liveAddress(addresses?.PhusdSusdsPair);
  const phUsd = liveAddress(addresses?.PhUSD);
  const sUsds = liveAddress(addresses?.SUSDS);

  const reserves = useReadContract({
    address: pair,
    abi: uniV2PairAbi,
    functionName: 'getReserves',
    query: { enabled: !!pair, refetchInterval: REFETCH_MS },
  });

  // token0 is fixed at pair creation, so it is read once and never polled.
  const token0 = useReadContract({
    address: pair,
    abi: uniV2PairAbi,
    functionName: 'token0',
    query: { enabled: !!pair },
  });

  const sUsdsRate = useReadContract({
    address: sUsds,
    abi: erc4626Abi,
    functionName: 'convertToAssets',
    args: [ONE],
    query: { enabled: !!sUsds, refetchInterval: REFETCH_MS },
  });

  const isLoading = reserves.isLoading || token0.isLoading || sUsdsRate.isLoading;
  const isError = reserves.isError || token0.isError || sUsdsRate.isError;
  const error = (reserves.error || token0.error || sUsdsRate.error) as Error | null;

  let price: number | null = null;
  const r = reserves.data as readonly [bigint, bigint, number] | undefined;
  const t0 = token0.data as Address | undefined;
  const rate = sUsdsRate.data;

  if (r && t0 && phUsd && typeof rate === 'bigint') {
    const phIs0 = t0.toLowerCase() === phUsd.toLowerCase();
    const rPh = Number(phIs0 ? r[0] : r[1]) / 1e18;
    const rS = Number(phIs0 ? r[1] : r[0]) / 1e18;
    if (rPh > 0 && rS > 0) {
      price = phPrice(rS, rPh, Number(rate) / 1e18);
    }
  }

  return { price, isLoading, isError, error };
}

export default usePhusdPrice;
