import { useAccount, useChainId, useConfig, type Config } from 'wagmi';
import { readContracts } from 'wagmi/actions';
import { useQuery } from '@tanstack/react-query';
import { zeroAddress } from 'viem';
import { mainnet } from 'viem/chains';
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
import { happeningItems, type HappeningItem, type HappeningReads } from '../lib/happeningNow';
import { toNum } from '../lib/uniV2Math';
import { freeMainnetClient } from '../wagmiConfig';
import type { ContractAddresses } from '../types/contracts';

/**
 * The strip shows on every tab, to every visitor, and nothing on it changes fast,
 * so it makes one request (a multicall) when the app opens and then at most one
 * every ten minutes while the page is visible. The tab an item opens has the
 * up-to-the-minute figures.
 */
export const HAPPENING_REFRESH_MS = 10 * 60_000;

const [POOL_A, POOL_B, POOL_C] = STABLE_POOLS;

/** Items for the "Happening now" strip. A contract that is absent or unreadable is left out. */
export function useHappeningNow(): HappeningItem[] {
  const { address: wallet } = useAccount();
  const chainId = useChainId();
  const { addresses } = useContractAddresses();
  const { isPollingEnabled } = usePolling();
  const config = useConfig();

  const { data, isError } = useQuery({
    queryKey: ['happening-now', chainId, addresses?.NFTBonfire, wallet],
    queryFn: () => readHappening(config, chainId, addresses!, wallet ?? zeroAddress),
    enabled: !!addresses,
    // Also stops a re-read each time the visitor comes back to the browser tab.
    staleTime: HAPPENING_REFRESH_MS,
    refetchInterval: isPollingEnabled ? HAPPENING_REFRESH_MS : false,
    retry: false,
  });
  return data && !isError ? happeningItems(data) : [];
}

/** Everything the strip shows, in one multicall. */
async function readHappening(
  config: Config, chainId: number, addresses: ContractAddresses, wallet: `0x${string}`,
): Promise<HappeningReads> {
  const { address: minter, lockable } = activeDiscountMinter(addresses);
  const bonfire = liveAddress(addresses.NFTBonfire);
  const booster = liveAddress(addresses.AntimatterBooster);
  const sya = liveAddress(addresses.StableYieldAccumulator);
  if (!minter && !bonfire && !booster && !sya) return {};

  // An absent contract is read at the zero address, which fails and drops its item.
  const whaleContract = { address: minter ?? zeroAddress, abi: batchNftMinterNudgeDiscountAbi } as const;
  const bonfireContract = { address: bonfire ?? zeroAddress, abi: nftBonfireAbi } as const;
  const boosterContract = { address: booster ?? zeroAddress, abi: antimatterBoosterAbi } as const;
  const boostOf = (pool: (typeof STABLE_POOLS)[number]) =>
    ({ ...boosterContract, functionName: 'previewBoost', args: [liveAddress(addresses[pool.addressKey]) ?? zeroAddress, 0n] }) as const;

  const contracts = [
    lockable
      ? ({ ...whaleContract, abi: batchNftMinterNudgeDiscountLockableAbi, functionName: 'previewBatchFor', args: [wallet] } as const)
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
    { address: sya ?? zeroAddress, abi: stableYieldAccumulatorAbi, functionName: 'getTotalYield' },
  ] as const;
  // On mainnet, public endpoints only: this must never spend the paid fallback's allowance.
  // Elsewhere the app's own transport, which also copes with Anvil having no multicall contract.
  const results = chainId === mainnet.id
    ? await freeMainnetClient.multicall({ contracts, allowFailure: true, batchSize: 0 })
    : await readContracts(config, { contracts, allowFailure: true });
  // With an endpoint down, viem reports every read as failed instead of throwing.
  if (results.every((r) => r.status === 'failure')) throw new Error('Happening now: no read succeeded');

  // A failed read comes back as `undefined` here, and drops its item below.
  const [batch, whaleBoost, whalePercent, whalePaused, payout, rate, max, bonfirePaused, boostBps, boostPaused, boostA, boostB, boostC, totalYield] =
    results.map((r) => r.result) as [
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
  return reads;
}
