import { useMemo } from 'react';
import { useReadContract } from 'wagmi';
import { erc4626Abi, isAddressEqual } from 'viem';
import { useContractAddresses } from '../contexts/ContractAddressContext';
import { usePolling } from '../contexts/PollingContext';
import { liveAddress } from '../lib/liveAddress';
import { uniV2PairAbi } from '../lib/uniboostPoolMath';
import { WAD, hasLiquidity, type PoolState } from '../lib/uniV2Math';

const REFETCH_MS = 12_000;

/**
 * Live phUSD/sUSDS Uniswap V2 reserves plus the sUSDS share price, or
 * `undefined` while any of it is unknown. The reads match `usePhusdPrice`, so
 * mounting both costs nothing extra.
 */
export function usePhusdPool(): PoolState | undefined {
  const { addresses } = useContractAddresses();
  const { isPollingEnabled } = usePolling();
  const pair = liveAddress(addresses?.PhusdSusdsPair);
  const phUsd = liveAddress(addresses?.PhUSD);
  const sUsds = liveAddress(addresses?.SUSDS);
  const refetchInterval = isPollingEnabled ? REFETCH_MS : false;

  const { data: reserves } = useReadContract({
    address: pair, abi: uniV2PairAbi, functionName: 'getReserves', query: { enabled: !!pair, refetchInterval },
  });
  const { data: token0 } = useReadContract({
    address: pair, abi: uniV2PairAbi, functionName: 'token0', query: { enabled: !!pair },
  });
  const { data: totalSupply } = useReadContract({
    address: pair, abi: uniV2PairAbi, functionName: 'totalSupply', query: { enabled: !!pair },
  });
  const { data: spx } = useReadContract({
    address: sUsds, abi: erc4626Abi, functionName: 'convertToAssets', args: [WAD], query: { enabled: !!sUsds, refetchInterval },
  });

  return useMemo(() => {
    const r = reserves as readonly [bigint, bigint, number] | undefined;
    if (!r || !token0 || !phUsd || typeof totalSupply !== 'bigint' || typeof spx !== 'bigint') return undefined;
    const phIs0 = isAddressEqual(token0 as `0x${string}`, phUsd);
    const pool = { rPh: phIs0 ? r[0] : r[1], rS: phIs0 ? r[1] : r[0], totalSupply, spx };
    return hasLiquidity(pool) && spx > 0n ? pool : undefined;
  }, [reserves, token0, totalSupply, spx, phUsd]);
}
