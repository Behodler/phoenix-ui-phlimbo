import { useAccount, useReadContract, useReadContracts } from 'wagmi';
import { zeroAddress } from 'viem';
import {
  antimatterBoosterAbi,
  batchNftMinterNudgeDiscountAbi,
  batchNftMinterNudgeDiscountLockableAbi,
  nftBonfireAbi,
  stableYieldAccumulatorAbi,
} from '@behodler/phase2-wagmi-hooks';
import { useContractAddresses } from '../contexts/ContractAddressContext';
import { usePolling } from '../contexts/PollingContext';
import { STABLE_POOLS } from '../data/stableStakerPools';
import { activeDiscountMinter } from '../lib/discountMinter';
import { liveAddress } from '../lib/liveAddress';
import { syaHarvesterAbi } from '../lib/syaHarvesterAbi';
import { happeningItems, type HappeningItem, type HappeningReads } from '../lib/happeningNow';
import { toNum } from '../lib/uniV2Math';

/**
 * The strip shows on every tab, to every visitor, so it reads once a minute (one
 * multicall) rather than on the 12 s heartbeat. react-query pauses it while the
 * browser tab is hidden.
 */
const REFRESH_MS = 60_000;

const [POOL_A, POOL_B, POOL_C] = STABLE_POOLS;

/** Items for the "Happening now" strip. A contract that is absent or unreadable is left out. */
export function useHappeningNow(): HappeningItem[] {
  const { address: wallet } = useAccount();
  const { addresses } = useContractAddresses();
  const { isPollingEnabled } = usePolling();

  const { address: minter, lockable } = activeDiscountMinter(addresses);
  const bonfire = liveAddress(addresses?.NFTBonfire);
  const booster = liveAddress(addresses?.AntimatterBooster);
  const harvester = liveAddress(addresses?.SYAHarvester);

  const { data: syaRaw } = useReadContract({
    address: harvester, abi: syaHarvesterAbi, functionName: 'sya', query: { enabled: !!harvester, staleTime: Infinity },
  });
  const sya = liveAddress(syaRaw);

  const whaleContract = { address: minter, abi: batchNftMinterNudgeDiscountAbi } as const;
  const bonfireContract = { address: bonfire, abi: nftBonfireAbi } as const;
  const boosterContract = { address: booster, abi: antimatterBoosterAbi } as const;
  const boostOf = (pool: (typeof STABLE_POOLS)[number]) =>
    ({ ...boosterContract, functionName: 'previewBoost', args: [liveAddress(addresses?.[pool.addressKey]) ?? zeroAddress, 0n] }) as const;

  const { data } = useReadContracts({
    contracts: [
      lockable
        ? ({ address: minter, abi: batchNftMinterNudgeDiscountLockableAbi, functionName: 'previewBatchFor', args: [wallet ?? zeroAddress] } as const)
        : ({ ...whaleContract, functionName: 'previewBatch' } as const),
      { ...whaleContract, functionName: 'previewBoost' },
      { ...whaleContract, functionName: 'discountPercent' },
      { ...whaleContract, functionName: 'paused' },
      { ...bonfireContract, functionName: 'pendingPayout' },
      { ...bonfireContract, functionName: 'ratePerDay' },
      { ...bonfireContract, functionName: 'maxPayout' },
      { ...bonfireContract, functionName: 'paused' },
      { ...boosterContract, functionName: 'boostBps' },
      { ...boosterContract, functionName: 'paused' },
      boostOf(POOL_A),
      boostOf(POOL_B),
      boostOf(POOL_C),
      { address: sya, abi: stableYieldAccumulatorAbi, functionName: 'getTotalYield' },
    ],
    query: {
      enabled: !!(minter || bonfire || booster || sya),
      refetchInterval: isPollingEnabled ? REFRESH_MS : false,
    },
  });
  if (!data) return [];

  // A failed read comes back as `undefined` here, and drops its item below.
  const [batch, whaleBoost, whalePercent, whalePaused, payout, rate, max, bonfirePaused, boostBps, boostPaused, boostA, boostB, boostC, totalYield] =
    data.map((r) => r.result) as [
      (readonly [bigint, bigint, bigint, bigint, bigint, bigint, bigint, boolean?])?,
      (readonly [bigint, number, number, bigint])?,
      number?, boolean?, bigint?, bigint?, bigint?, boolean?, (number | bigint)?, boolean?,
      (readonly [boolean, ...unknown[]])?, (readonly [boolean, ...unknown[]])?, (readonly [boolean, ...unknown[]])?,
      bigint?,
    ];

  const reads: HappeningReads = {};
  if (minter && batch && whaleBoost && whalePercent !== undefined && whalePaused !== undefined) {
    reads.whale = {
      free: Number(batch[0]),
      total: Number(batch[1]),
      percent: whaleBoost[1] > 0 ? whaleBoost[2] : whalePercent,
      paused: whalePaused,
      lockedOut: batch[7] === true,
    };
  }
  if (bonfire && payout !== undefined && rate !== undefined && max !== undefined && bonfirePaused !== undefined) {
    reads.bonfire = { amount: toNum(payout, 18), perDay: toNum(rate, 18), max: max === 0n ? null : toNum(max, 18), paused: bonfirePaused };
  }
  const boosts = [boostA, boostB, boostC];
  if (booster && boostBps !== undefined && boostPaused !== undefined && boosts.some((b) => b)) {
    reads.boost = {
      percent: Number(boostBps) / 100,
      stables: STABLE_POOLS.filter((_, i) => boosts[i]?.[0] === true).map((p) => p.symbol),
      paused: boostPaused,
    };
  }
  if (sya && totalYield !== undefined) reads.yieldUsd = toNum(totalYield, 18);
  return happeningItems(reads);
}
