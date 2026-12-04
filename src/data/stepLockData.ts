import eyeImg from '../assets/EYE.webp';
import scxImg from '../assets/SCX.webp';
import flaxImg from '../assets/Flax.webp';

/**
 * STATIC CONFIG ONLY — Step Lock panel (phlimbo-ui stories 106/107).
 *
 * Names, art and the MintPageView row each protocol NFT kind is read from.
 * Every figure the panel shows (balances, prices, the lock, escrow, owed
 * refunds, cooldown, caps) is a live `StepLockGate` / lockable-minter /
 * MintPageView read in `useStepLock`; nothing here is a simulated value.
 */

export type StepLockKindId = 'EYE' | 'SCX' | 'FLX';

export interface StepLockKind {
  id: StepLockKindId;
  /** Full on-screen name. Never a ticker. */
  name: string;
  image: string;
  /** MintPageView row (and `nftStaticConfig.tokenPrefix`) the kind's price, balance and dispatcher index come from. */
  tokenPrefix: 'EYE' | 'SCX' | 'Flax';
}

/**
 * Protocol NFT kinds in display (and list) order. That is also ascending
 * dispatcher index on every deployment so far (EYE 1, SCX 2, Flax 3), the order
 * `StepLockGate` burns escrow on a claim.
 */
export const STEP_LOCK_KINDS: readonly StepLockKind[] = [
  { id: 'EYE', name: 'EYE Ignition', image: eyeImg, tokenPrefix: 'EYE' },
  { id: 'SCX', name: 'Smouldering Scarcity', image: scxImg, tokenPrefix: 'SCX' },
  { id: 'FLX', name: 'Flax Wild Fire', image: flaxImg, tokenPrefix: 'Flax' },
];

export type KindCounts = Record<StepLockKindId, number>;

export const EMPTY_COUNTS: KindCounts = { EYE: 0, SCX: 0, FLX: 0 };

/** Selection reset when the holder starts "Lock more steps" (story-106 canvas). */
export const EXTEND_SELECTION: KindCounts = { EYE: 1, SCX: 0, FLX: 0 };
