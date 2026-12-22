import { useReadContracts } from 'wagmi';
import { zeroAddress } from 'viem';
import { phlimboV3Abi, stableStakerV2Abi } from '@behodler/phase2-wagmi-hooks';
import { useContractAddresses } from '../contexts/ContractAddressContext';
import { usePolling } from '../contexts/PollingContext';
import { usePhusdPool } from './usePhusdPool';
import { liveAddress } from '../lib/liveAddress';
import { simplePool, type RewardStream, type SimplePool } from '../lib/earnings';
import { poolPrice, toNum } from '../lib/uniV2Math';

const REFRESH_MS = 60_000;

export interface EarningsInputs {
  pool: SimplePool;
  /** Live phUSD price in USD. */
  price: number;
  farm: RewardStream;
  staker: RewardStream;
}

/**
 * Live rates and pool sizes for the calculator. Needs no wallet. `undefined`
 * until every figure is known: a missing one is never replaced by a guess.
 */
export function useEarningsInputs(): EarningsInputs | undefined {
  const { addresses } = useContractAddresses();
  const { isPollingEnabled } = usePolling();
  const poolState = usePhusdPool();
  const farm = liveAddress(addresses?.PhlimboV3);
  const staker = liveAddress(addresses?.StableStakerV2);
  const usdc = liveAddress(addresses?.USDC);

  const { data } = useReadContracts({
    contracts: [
      { address: farm, abi: phlimboV3Abi, functionName: 'rewardPerSecond' },
      { address: farm, abi: phlimboV3Abi, functionName: 'PRECISION' },
      { address: farm, abi: phlimboV3Abi, functionName: 'totalStaked' },
      { address: staker, abi: stableStakerV2Abi, functionName: 'poolInfo', args: [usdc ?? zeroAddress] },
    ],
    allowFailure: false,
    query: { enabled: !!farm && !!staker && !!usdc, refetchInterval: isPollingEnabled ? REFRESH_MS : false },
  });

  const price = poolPrice(poolState);
  if (!data || !poolState || !(price > 0)) return undefined;
  const [rate, precision, farmStaked, [antimatterPerSecond, , , usdcStaked]] = data;
  if (precision === 0n) return undefined;
  return {
    pool: simplePool(poolState),
    price,
    farm: { perSecond: Number(rate) / Number(precision) / 1e6, totalStaked: toNum(farmStaked, 18) },
    staker: { perSecond: toNum(antimatterPerSecond, 18), totalStaked: toNum(usdcStaked, 6) },
  };
}
