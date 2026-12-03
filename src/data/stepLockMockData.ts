import eyeImg from '../assets/EYE.webp';
import scxImg from '../assets/SCX.webp';
import flaxImg from '../assets/Flax.webp';

/**
 * MOCK DATA — Step Lock panel (phlimbo-ui story 106).
 *
 * Every value in this file is invented for the admin-only Step Lock preview
 * (`src/components/vault/stepLock/StepLockPanelMock.tsx`). Nothing here is read
 * from, or sent to, a contract. The rules the panel mirrors come from the
 * nft-staking `StepLockGate`; the live-wiring story replaces these constants
 * with contract reads.
 */

/** MOCK: `StepLockGate.maxReservedSteps`. */
export const MAX_RESERVED_STEPS = 10;

/** MOCK: seconds between steps, used only for tile ETAs (10h per step). */
export const STEP_INTERVAL_SECS = 36_000;

/** MOCK: owner-set relock cooldown, whole hours (contract range 1–168). */
export const DEFAULT_COOLDOWN_HOURS = 1;

export type StepLockKindId = 'EYE' | 'SCX' | 'FLX';

export interface StepLockKind {
  id: StepLockKindId;
  /** Full on-screen name. Never a ticker. */
  name: string;
  image: string;
  /** MOCK wallet balance. */
  bal: number;
  /** MOCK current mint price, USD. */
  price: number;
}

/** Protocol NFT kinds in display (and list) order. MOCK balances and prices. */
export const STEP_LOCK_KINDS: readonly StepLockKind[] = [
  { id: 'EYE', name: 'EYE Ignition', image: eyeImg, bal: 4, price: 10.96 },
  { id: 'SCX', name: 'Smouldering Scarcity', image: scxImg, bal: 3, price: 10.72 },
  { id: 'FLX', name: 'Flax Wild Fire', image: flaxImg, bal: 2, price: 10.04 },
];

export type KindCounts = Record<StepLockKindId, number>;

/** MOCK: the form's initial selection. */
export const DEFAULT_SELECTION: KindCounts = { EYE: 2, SCX: 2, FLX: 1 };

/** MOCK: selection reset when the holder starts "Lock more steps". */
export const EXTEND_SELECTION: KindCounts = { EYE: 1, SCX: 0, FLX: 0 };

/** MOCK: the wallet holding the lock in the "other" and "lapsed" scenarios. */
export const MOCK_OTHER_LOCKER = '0x7a3e…91cF';

/** MOCK: steps already arrived when the panel first renders. */
export const DEFAULT_STEPS_ARRIVED = 3;

/** MOCK: lock size for the "mine" / "other" / "lapsed" scenarios. */
export const DEFAULT_RESERVED = 5;

/** MOCK: protocol NFTs held by the gate for the "mine" scenario. */
export const DEFAULT_HELD: KindCounts = { EYE: 1, SCX: 2, FLX: 1 };

/** MOCK: protocol NFTs owed back when "Has NFTs to collect" is on. */
export const DEFAULT_OWED: KindCounts = { EYE: 0, SCX: 2, FLX: 1 };

/** MOCK: seconds until the next step when the panel first renders (5h). */
export const DEFAULT_SECS_TO_NEXT_STEP = 18_000;

/** MOCK: seconds of the cooldown already elapsed when the cooldown scenario opens (18 min). */
export const COOLDOWN_ELAPSED_SECS = 1_080;

/** MOCK: "next step arrives" never pushes stepsArrived past this. */
export const MAX_MOCK_STEPS_ARRIVED = 12;

export const STEP_LOCK_MOCK_TOAST = 'Step lock is mocked on this page. Nothing was sent.';
