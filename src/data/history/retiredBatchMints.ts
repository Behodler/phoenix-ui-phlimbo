import type { BatchMintRow } from '../../hooks/useEventHistory';
import rows from './nudgeDiscountMinterBatchMints.mainnet.json';

/**
 * Frozen history of the retired NudgeDiscountBatchMinter (0xD412…C42a), retired at
 * the 2026-12-04 step-lock cutover: 34 rows, blocks 26448947 → 26552650, captured
 * from the live history.json before the indexer stopped tracking that minter
 * (story 109). The indexer now only serves the live lockable minter's rows.
 */
export const RETIRED_MINTER_BATCH_MINTS: readonly BatchMintRow[] = rows as BatchMintRow[];
