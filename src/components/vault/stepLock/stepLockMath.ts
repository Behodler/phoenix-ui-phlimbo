import type { Address } from 'viem';
import { STEP_LOCK_KINDS, type KindCounts, type StepLockKindId } from '../../../data/stepLockData';

/** Plural suffix: `''` for exactly 1, otherwise `'s'`. */
export const pl = (n: number): string => (n === 1 ? '' : 's');

/** Total across kinds. */
export const sumCounts = (m: Partial<KindCounts>): number =>
  STEP_LOCK_KINDS.reduce((a, k) => a + (m[k.id] ?? 0), 0);

/** `"2 Smouldering Scarcity, 1 Flax Wild Fire"`, kinds in display order, zero counts skipped. */
export const listOf = (m: Partial<KindCounts>): string =>
  STEP_LOCK_KINDS.filter((k) => (m[k.id] ?? 0) > 0)
    .map((k) => `${m[k.id]} ${k.name}`)
    .join(', ');

/**
 * Seconds until step `n` arrives, given `filled` steps already arrived.
 *
 * `secsToNextStep` is the live "next discount NFT" countdown and
 * `stepIntervalSecs` the time one more step takes at the current stream rate
 * (P0 in USDC / rate). There is no fixed interval: either being unknown (no
 * stream, paused) makes the ETA unknown (`null`) for any step not yet arrived.
 */
export const untilFill = (
  n: number,
  filled: number,
  secsToNextStep: number | null,
  stepIntervalSecs: number | null,
): number | null => {
  if (n <= filled) return 0;
  if (secsToNextStep === null) return null;
  if (n === filled + 1) return secsToNextStep;
  if (stepIntervalSecs === null) return null;
  return secsToNextStep + (n - filled - 1) * stepIntervalSecs;
};

/** Tile ETA text: `arrived`, `<1h`, `≈5h`, `≈1d 3h`; `—` when unknown. */
export const eta = (s: number | null): string => {
  if (s === null) return '—';
  if (s <= 0) return 'arrived';
  const h = Math.round(s / 3600);
  if (h < 1) return '<1h';
  const d = Math.floor(h / 24);
  const r = h % 24;
  return '≈' + (d ? `${d}d${r ? ` ${r}h` : ''}` : `${h}h`);
};

/** Cooldown remaining as `0h 42m`. */
export const cooldownText = (secsLeft: number): string =>
  `${Math.floor(secsLeft / 3600)}h ${String(Math.floor((secsLeft % 3600) / 60)).padStart(2, '0')}m`;

/** A protocol NFT kind as the lock transaction sees it. */
export interface LockKindInput {
  id: StepLockKindId;
  /** ERC1155 tokenId on NFTMinterV2 (the dispatcher index, from MintPageView). */
  dispatcherIndex: number;
  /** MintPageView `priceRaw`; `undefined` when not loaded (sorted after every priced kind). */
  priceRaw: bigint | undefined;
}

export interface OrderedLock {
  /** `safeBatchTransferFrom` ids. `ids[0]` is the kind a NEW lock burns one of. */
  ids: bigint[];
  amounts: bigint[];
  /** The kinds, in the same order as `ids`. */
  kinds: StepLockKindId[];
}

/**
 * Build the `safeBatchTransferFrom(wallet, StepLockGate, ids, amounts, "")`
 * arrays for a lock or an extension (story 107).
 *
 * `StepLockGate` burns one NFT of `ids[0]` on a NEW lock, so the CHEAPEST
 * selected kind goes first: price ascending (MintPageView `priceRaw`), ties
 * broken by ascending dispatcher index (EYE → SCX → FLX). Kinds with a zero
 * amount are left out of both arrays (the gate rejects zero amounts).
 * Extensions burn nothing, but use the same order for consistency.
 */
export function orderLockIds(selection: KindCounts, kinds: readonly LockKindInput[]): OrderedLock {
  const picked = kinds.filter((k) => (selection[k.id] ?? 0) > 0);
  picked.sort((a, b) => {
    if (a.priceRaw !== b.priceRaw) {
      if (a.priceRaw === undefined) return 1;
      if (b.priceRaw === undefined) return -1;
      return a.priceRaw < b.priceRaw ? -1 : 1;
    }
    return a.dispatcherIndex - b.dispatcherIndex;
  });
  return {
    ids: picked.map((k) => BigInt(k.dispatcherIndex)),
    amounts: picked.map((k) => BigInt(selection[k.id])),
    kinds: picked.map((k) => k.id),
  };
}

export type TileKind = 'arrived' | 'pending' | 'lapses';

export interface StepTile {
  n: number;
  kind: TileKind;
  label: string;
  eta: string;
}

/** Steps 1..n+1: arrived (grey), pending (dashed), and the step that lapses the lock (orange). */
export const buildTiles = (
  n: number,
  pendingLabel: string,
  filled: number,
  secsToNextStep: number | null,
  stepIntervalSecs: number | null,
): StepTile[] => {
  const out: StepTile[] = [];
  for (let i = 1; i <= n + 1; i++) {
    const kind: TileKind = i > n ? 'lapses' : i <= filled ? 'arrived' : 'pending';
    out.push({
      n: i,
      kind,
      label: kind === 'lapses' ? 'lock lapses' : kind === 'arrived' ? 'arrived' : pendingLabel,
      eta: eta(untilFill(i, filled, secsToNextStep, stepIntervalSecs)),
    });
  }
  return out;
};

/** What the Step Lock panel shows. */
export type StepLockStatus =
  /** Reads still in flight. */
  | 'loading'
  /** Locking is switched off or paused, or the gate cannot be read (no lock recorded). */
  | 'unavailable'
  | 'unlocked'
  | 'cooldown'
  /** The connected wallet holds the live lock. */
  | 'mine'
  /** Another wallet holds the live lock. */
  | 'other'
  /** A lock is recorded but no longer live (`potSteps() > reserved`). */
  | 'lapsed';

export interface StepLockDeriveInput {
  /** The multicall has resolved. */
  loaded: boolean;
  /** `lockInfo()` read succeeded (it reverts when the minter's `potSteps()` does). */
  lockReadOk: boolean;
  enabled: boolean;
  paused: boolean;
  holder: Address | undefined;
  reserved: number;
  live: boolean;
  /** `relockAllowedAt()`, unix seconds; 0 before any lock has ended. */
  relockAllowedAt: number;
  /** The latest block timestamp, extrapolated to now (unix seconds). */
  nowSec: number;
  wallet: Address | undefined;
}

const ZERO = '0x0000000000000000000000000000000000000000';

/**
 * Map the gate's on-chain reads to a panel state (story 107 mapping table).
 *
 * A recorded lock is shown whatever the gate's `enabled` / `paused` flags say:
 * those only refuse NEW locks, and the holder can still mint. With no lock
 * recorded, `!enabled || paused` makes locking unavailable; otherwise the
 * relock cooldown decides between `cooldown` and `unlocked`.
 */
export function deriveStepLockStatus(input: StepLockDeriveInput): StepLockStatus {
  if (!input.loaded) return 'loading';
  if (!input.lockReadOk) return 'unavailable';
  const holder = input.holder && input.holder.toLowerCase() !== ZERO ? input.holder : undefined;
  if (holder) {
    if (!input.live) return 'lapsed';
    return input.wallet && holder.toLowerCase() === input.wallet.toLowerCase() ? 'mine' : 'other';
  }
  if (!input.enabled || input.paused) return 'unavailable';
  if (input.relockAllowedAt > 0 && input.nowSec < input.relockAllowedAt) return 'cooldown';
  return 'unlocked';
}
