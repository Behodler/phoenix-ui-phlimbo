import { useEffect, useMemo, useState } from 'react';
import type { Abi, Address, Hash } from 'viem';
import { parseEventLogs, zeroAddress } from 'viem';
import { useAccount, useBlock, usePublicClient, useReadContracts, useWriteContract } from 'wagmi';
import {
  batchNftMinterNudgeDiscountLockableAbi,
  nftMinterV2Abi,
  stepLockGateAbi,
} from '@behodler/phase2-wagmi-hooks';
import { useContractAddresses } from '../contexts/ContractAddressContext';
import { usePolling } from '../contexts/PollingContext';
import { useToast } from '../components/ui/ToastProvider';
import { useMinterPageView } from './useMinterPageView';
import { useClaimNftHoldings } from './useClaimNftHoldings';
import { nftStaticConfig } from '../data/nftMockData';
import { EMPTY_COUNTS, STEP_LOCK_KINDS, type KindCounts, type StepLockKindId } from '../data/stepLockData';
import {
  deriveStepLockStatus,
  orderLockIds,
  type LockKindInput,
  type StepLockStatus,
} from '../components/vault/stepLock/stepLockMath';
import { decodeContractError } from '../lib/decodeContractError';
import { liveAddress } from '../lib/liveAddress';
import { log } from '../utils/logger';

/** Same heartbeat as `useDiscountBatchMinter`. */
const STEP_LOCK_REFRESH_INTERVAL_MS = 12_000;

/**
 * NFTMinterV2 plus `StepLockGate`'s custom errors. A lock is a
 * `safeBatchTransferFrom` into the gate, so a refused lock reverts inside the
 * gate's receive hook and bubbles up through NFTMinterV2; viem only decodes
 * the `StepLock__*` names when they are in the ABI it was given.
 */
export const STEP_LOCK_TRANSFER_ABI = [
  ...nftMinterV2Abi,
  ...stepLockGateAbi.filter((item) => item.type === 'error'),
] as const satisfies Abi;

/** One protocol NFT kind, with its live figures. */
export interface StepLockKindView {
  id: StepLockKindId;
  /** ERC1155 tokenId / dispatcher index; 0 until MintPageView loads. */
  dispatcherIndex: number;
  /** MintPageView `priceRaw` in the payment token's units (USDC, 6 dp). */
  priceRaw: bigint | undefined;
  priceDecimals: number;
  /** Wallet balance of this protocol NFT. */
  balance: number;
}

export type StepLockPhase = 'idle' | 'locking' | 'withdrawing';

export interface StepLockState {
  status: StepLockStatus;
  /** `StepLockGate`, undefined when it is the zero address. */
  gate: Address | undefined;
  wallet: Address | undefined;
  /** `lockInfo().holder` (undefined with no lock recorded). */
  holder: Address | undefined;
  reserved: number;
  /** Lockable minter `potSteps()`: the steps that have arrived. */
  stepsArrived: number;
  /** `min(maxReservedSteps, maxFreePerBatch - 1)`: the most steps one lock may hold. */
  maxReserved: number;
  cooldownHours: number;
  /** Seconds left in the relock cooldown (0 when none), extrapolated from the latest block. */
  cooldownSecsLeft: number;
  /** `relockAllowedAt()` (unix seconds, 0 before any lock has ended). */
  relockAllowedAt: number;
  enabled: boolean;
  paused: boolean;
  kinds: StepLockKindView[];
  /** `escrowOf(id)` per kind: protocol NFTs held for the current lock. */
  held: KindCounts;
  /** `owed(wallet, id)` per kind: refunds waiting for `withdraw`. */
  owed: KindCounts;
  phase: StepLockPhase;
  /** New lock or extension: `safeBatchTransferFrom(wallet, gate, ids, amounts, "")`, cheapest kind first. */
  lock: (selection: KindCounts) => Promise<void>;
  /** `withdraw(ids)` for every kind with `owed > 0`. */
  withdraw: () => Promise<void>;
}

type ReadResult = { status: 'success' | 'failure'; result?: unknown };

/**
 * Live wiring for the Step Lock panel (story 107): nft-staking `StepLockGate`
 * plus `BatchNFTMinterNudgeDiscountLockable`.
 *
 * One multicall of gate + lockable-minter reads, polled on the 12 s heartbeat
 * and gated on a non-zero `StepLockGate`. Reads tolerate failure individually,
 * because `lockInfo()` reverts whenever the minter's `potSteps()` does.
 * The cooldown is compared against the latest block timestamp, extrapolated
 * between reads on a 1 s clock, and `relockAllowedAt()` is re-read every poll
 * (the owner can change the cooldown).
 *
 * Writes: `lock` (new lock or extension; the holder must send their own NFTs,
 * so it is a `safeBatchTransferFrom` from the wallet into the gate, no
 * approval) and `withdraw`. There is no claim here: the lock holder's claim is
 * the Whale mint button's `claim` mode (`useDiscountBatchMinter`).
 */
export function useStepLock(): StepLockState {
  const { address: wallet } = useAccount();
  const { addresses, networkType } = useContractAddresses();
  const { isPollingEnabled } = usePolling();
  const { addToast } = useToast();
  const publicClient = usePublicClient();
  const { writeContractAsync } = useWriteContract();
  const { data: mintView } = useMinterPageView();

  const gate = liveAddress(addresses?.StepLockGate);
  const minter = liveAddress(addresses?.NudgeDiscountLockableBatchMinter);
  const active = !!gate && !!minter;
  const refetchInterval = isPollingEnabled ? STEP_LOCK_REFRESH_INTERVAL_MS : false;

  const indices = STEP_LOCK_KINDS.map((k) => mintView?.[k.tokenPrefix]?.dispatcherIndex ?? 0);
  const indicesKnown = indices.every((i) => i > 0);
  const [eyeId, scxId, flxId] = indices.map((i) => BigInt(i));
  const owner = wallet ?? zeroAddress;

  const g = { address: gate, abi: stepLockGateAbi } as const;
  const m = { address: minter, abi: batchNftMinterNudgeDiscountLockableAbi } as const;
  const { data: readsRaw, refetch } = useReadContracts({
    contracts: [
      { ...g, functionName: 'lockInfo' },
      { ...g, functionName: 'relockAllowedAt' },
      { ...g, functionName: 'relockCooldownHours' },
      { ...g, functionName: 'enabled' },
      { ...g, functionName: 'paused' },
      { ...g, functionName: 'maxReservedSteps' },
      { ...g, functionName: 'nftToken' },
      { ...m, functionName: 'potSteps' },
      { ...m, functionName: 'maxFreePerBatch' },
      { ...g, functionName: 'escrowOf', args: [eyeId] },
      { ...g, functionName: 'escrowOf', args: [scxId] },
      { ...g, functionName: 'escrowOf', args: [flxId] },
      { ...g, functionName: 'owed', args: [owner, eyeId] },
      { ...g, functionName: 'owed', args: [owner, scxId] },
      { ...g, functionName: 'owed', args: [owner, flxId] },
    ],
    allowFailure: true,
    query: { enabled: active && indicesKnown, refetchInterval },
  });
  const reads = readsRaw as readonly ReadResult[] | undefined;
  const ok = <T,>(i: number, fallback: T): T =>
    reads?.[i]?.status === 'success' ? (reads[i].result as T) : fallback;

  // Latest block timestamp, anchored to when it was read, for the cooldown.
  const { data: block, dataUpdatedAt: blockReadAtMs } = useBlock({
    query: { enabled: active, refetchInterval },
  });
  const blockTs = block ? Number(block.timestamp) : undefined;
  const [nowMs, setNowMs] = useState(Date.now);

  const lockRaw = ok<readonly [Address, bigint, boolean] | undefined>(0, undefined);
  const relockAllowedAt = Number(ok<bigint>(1, 0n));
  const cooldownHours = Number(ok<bigint>(2, 0n));
  const enabled = ok<boolean>(3, false);
  const paused = ok<boolean>(4, false);
  const maxReservedSteps = Number(ok<bigint>(5, 0n));
  const nftToken = liveAddress(ok<Address | undefined>(6, undefined));
  const stepsArrived = Number(ok<bigint>(7, 0n));
  const maxFreePerBatch = Number(ok<bigint>(8, 0n));
  const maxReserved = Math.max(0, Math.min(maxReservedSteps, maxFreePerBatch > 0 ? maxFreePerBatch - 1 : 0));

  const held: KindCounts = {
    EYE: Number(ok<bigint>(9, 0n)),
    SCX: Number(ok<bigint>(10, 0n)),
    FLX: Number(ok<bigint>(11, 0n)),
  };
  const owed: KindCounts = wallet
    ? { EYE: Number(ok<bigint>(12, 0n)), SCX: Number(ok<bigint>(13, 0n)), FLX: Number(ok<bigint>(14, 0n)) }
    : EMPTY_COUNTS;

  const nowSec =
    blockTs !== undefined ? blockTs + Math.max(0, nowMs - (blockReadAtMs || nowMs)) / 1000 : nowMs / 1000;
  const cooldownSecsLeft = relockAllowedAt > 0 ? Math.max(0, Math.ceil(relockAllowedAt - nowSec)) : 0;

  const holder = lockRaw && lockRaw[0].toLowerCase() !== zeroAddress ? lockRaw[0] : undefined;
  const status: StepLockStatus = !active
    ? 'unavailable'
    : deriveStepLockStatus({
      loaded: !!reads && blockTs !== undefined,
      lockReadOk: !!lockRaw,
      enabled,
      paused,
      holder,
      reserved: lockRaw ? Number(lockRaw[1]) : 0,
      live: lockRaw ? lockRaw[2] : false,
      relockAllowedAt,
      nowSec,
      wallet,
    });

  // Tick only while a cooldown is counting down.
  const ticking = status === 'cooldown';
  useEffect(() => {
    if (!ticking) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [ticking, blockReadAtMs]);

  const { nftHoldings, refetch: refetchHoldings } = useClaimNftHoldings(wallet, nftToken, refetchInterval);

  const kinds = useMemo<StepLockKindView[]>(
    () =>
      STEP_LOCK_KINDS.map((k) => {
        const row = mintView?.[k.tokenPrefix];
        const configId = nftStaticConfig.find((c) => c.tokenPrefix === k.tokenPrefix)?.id;
        return {
          id: k.id,
          dispatcherIndex: row?.dispatcherIndex ?? 0,
          priceRaw: row?.priceRaw,
          priceDecimals: row?.decimals ?? 6,
          balance: configId !== undefined ? (nftHoldings[configId] ?? 0) : 0,
        };
      }),
    [mintView, nftHoldings],
  );

  const [phase, setPhase] = useState<StepLockPhase>('idle');

  const explorerUrl = (hash: string) =>
    networkType === 'mainnet' ? `https://etherscan.io/tx/${hash}` : `https://sepolia.etherscan.io/tx/${hash}`;

  const failToast = (title: string, error: unknown) => {
    const decoded = decodeContractError(error);
    addToast(
      decoded.userRejected
        ? { type: 'error', title: 'Transaction Cancelled', description: 'You cancelled the transaction.', duration: 8000 }
        : { type: 'error', title, description: decoded.message, duration: 16000 },
    );
  };

  const waitFor = async (hash: Hash) => {
    if (!publicClient) throw new Error('No RPC client is available to wait for the transaction.');
    return publicClient.waitForTransactionReceipt({ hash });
  };

  const refreshAll = () => {
    void refetch();
    refetchHoldings();
  };

  const submitted = (hash: Hash) =>
    addToast({
      type: 'info',
      title: 'Transaction Submitted',
      description: 'Waiting for blockchain confirmation...',
      duration: 30000,
      action: { label: 'View on Etherscan', onClick: () => window.open(explorerUrl(hash), '_blank') },
    });

  const lock = async (selection: KindCounts) => {
    if (phase !== 'idle' || !gate || !wallet || !nftToken) return;
    const order = orderLockIds(
      selection,
      kinds.map<LockKindInput>((k) => ({ id: k.id, dispatcherIndex: k.dispatcherIndex, priceRaw: k.priceRaw })),
    );
    if (order.ids.length === 0 || order.ids.some((id) => id === 0n)) return;
    const extending = status === 'mine';
    try {
      setPhase('locking');
      addToast({
        type: 'info',
        title: 'Confirm in Wallet',
        description: extending
          ? 'Please confirm sending your protocol NFTs to extend your lock.'
          : 'Please confirm sending your protocol NFTs to the step lock.',
        duration: 30000,
      });
      const hash = await writeContractAsync({
        address: nftToken,
        abi: STEP_LOCK_TRANSFER_ABI,
        functionName: 'safeBatchTransferFrom',
        args: [wallet, gate, order.ids, order.amounts, '0x'],
      });
      submitted(hash);
      const receipt = await waitFor(hash);
      if (receipt.status !== 'success') throw new Error('The lock transaction reverted. Nothing was locked.');
      const events = parseEventLogs({ abi: stepLockGateAbi, logs: receipt.logs });
      const locked = events.find((e) => e.eventName === 'Locked' || e.eventName === 'LockExtended');
      const reservedNow =
        locked && 'reserved' in locked.args ? Number((locked.args as { reserved: bigint }).reserved) : undefined;
      addToast({
        type: 'success',
        title: extending ? 'Lock Extended' : 'Steps Locked',
        description:
          reservedNow !== undefined
            ? `Your lock now holds ${reservedNow} step${reservedNow === 1 ? '' : 's'}. Only you can mint the discount batch while it holds.`
            : 'Your lock is in place. Only you can mint the discount batch while it holds.',
        duration: 30000,
        action: { label: 'View Transaction', onClick: () => window.open(explorerUrl(hash), '_blank') },
      });
    } catch (error) {
      log.error('Step lock failed:', error);
      failToast(extending ? 'Extend Failed' : 'Lock Failed', error);
    } finally {
      setPhase('idle');
      refreshAll();
    }
  };

  const withdraw = async () => {
    if (phase !== 'idle' || !gate || !wallet) return;
    const ids = kinds.filter((k) => owed[k.id] > 0 && k.dispatcherIndex > 0).map((k) => BigInt(k.dispatcherIndex));
    if (ids.length === 0) return;
    try {
      setPhase('withdrawing');
      addToast({
        type: 'info',
        title: 'Confirm in Wallet',
        description: 'Please confirm collecting your protocol NFTs.',
        duration: 30000,
      });
      const hash = await writeContractAsync({
        address: gate,
        abi: stepLockGateAbi,
        functionName: 'withdraw',
        args: [ids],
      });
      submitted(hash);
      const receipt = await waitFor(hash);
      if (receipt.status !== 'success') throw new Error('The withdraw transaction reverted. Nothing was collected.');
      addToast({
        type: 'success',
        title: 'Protocol NFTs Collected',
        description: 'Your protocol NFTs are back in your wallet.',
        duration: 30000,
        action: { label: 'View Transaction', onClick: () => window.open(explorerUrl(hash), '_blank') },
      });
    } catch (error) {
      log.error('Step lock withdraw failed:', error);
      failToast('Withdraw Failed', error);
    } finally {
      setPhase('idle');
      refreshAll();
    }
  };

  return {
    status,
    gate,
    wallet,
    holder,
    reserved: lockRaw ? Number(lockRaw[1]) : 0,
    stepsArrived,
    maxReserved,
    cooldownHours,
    cooldownSecsLeft,
    relockAllowedAt,
    enabled,
    paused,
    kinds,
    held,
    owed,
    phase,
    lock,
    withdraw,
  };
}
