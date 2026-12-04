import type { Address } from 'viem';
import { liveAddress } from './liveAddress';
import type { ContractAddresses } from '../types/contracts';

/** The whale-discount batch minter the UI should talk to on this network. */
export interface ActiveDiscountMinter {
  address: Address | undefined;
  /**
   * True for `BatchNFTMinterNudgeDiscountLockable` (the step-lock successor,
   * read through `previewBatchFor(caller)`), false for the original
   * `BatchNFTMinterNudgeDiscount` (`previewBatch()`).
   */
  lockable: boolean;
}

/**
 * Resolve the live discount batch minter (story 107).
 *
 * `NudgeDiscountLockableBatchMinter` wins whenever it is deployed. Where its key
 * is still the zero-address placeholder (mainnet and Sepolia until the human's
 * manual address swap after the step-lock cutover), fall back to the original
 * `NudgeDiscountBatchMinter`, so those networks keep working unchanged. On Anvil
 * the original minter is frozen and paused by DeployMocks, so the lockable one
 * must be preferred.
 */
export function activeDiscountMinter(addresses: Partial<ContractAddresses> | undefined | null): ActiveDiscountMinter {
  const lockable = liveAddress(addresses?.NudgeDiscountLockableBatchMinter);
  if (lockable) return { address: lockable, lockable: true };
  return { address: liveAddress(addresses?.NudgeDiscountBatchMinter), lockable: false };
}
