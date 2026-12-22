import type { AnnihilationRow, BatchMintRow, BonfireBurnRow, EventHistory } from '../../../hooks/useEventHistory';
import { dedupeRows, newestFirst } from '../history/historyFormat';

export type ActivityKind = 'burn' | 'annihilation' | 'mint';
export type ActivityFilter = 'all' | ActivityKind;

export type ActivityItem =
  | { kind: 'burn'; row: BonfireBurnRow }
  | { kind: 'annihilation'; row: AnnihilationRow }
  | { kind: 'mint'; row: BatchMintRow };

/** Batch mints of the live minter plus the frozen rows of the retired one. */
export const allBatchMints = (history: EventHistory, frozen: readonly BatchMintRow[]) =>
  dedupeRows(frozen, history.batchMints);

/** Every burn, annihilation and batch mint as one list, newest first. */
export function buildActivity(history: EventHistory, frozen: readonly BatchMintRow[]): ActivityItem[] {
  const items: ActivityItem[] = [
    ...history.bonfireBurns.map((row) => ({ kind: 'burn' as const, row })),
    ...history.annihilations.map((row) => ({ kind: 'annihilation' as const, row })),
    ...allBatchMints(history, frozen).map((row) => ({ kind: 'mint' as const, row })),
  ];
  return newestFirst(items.map((item) => ({ item, blockNumber: item.row.blockNumber, logIndex: item.row.logIndex }))).map(
    (x) => x.item,
  );
}
