import { useMemo } from 'react';
import { useEventHistory, type BatchMintRow } from '../../../hooks/useEventHistory';
import retiredMinterBatchMints from '../../../data/history/nudgeDiscountMinterBatchMints.mainnet.json';
import RecentHistorySection, {
  AddressLink,
  AgeLink,
  HistoryCardList,
  HistoryRowCard,
  HistoryTable,
  HistoryTableRow,
  NftIcon,
  StatTiles,
  SummaryLine,
} from './RecentHistorySection';
import {
  BATCH_MINT_PAYMENT_DECIMALS,
  FREE_GREEN,
  dedupeRows,
  discountPercent,
  formatCount,
  formatTokenAmount,
  formatUtcDate,
  newestFirst,
  summarizeBatchMints,
  toBigInt,
} from './historyFormat';
import { LIQUID_SKY_PHOENIX_DISPATCHER_INDEX, historyNftFor } from './historyNfts';

const TEMPLATE = '70px minmax(0,1fr) 56px 56px 110px 56px';

/**
 * Frozen history of the retired NudgeDiscountBatchMinter (0xD412…C42a), retired at
 * the 2026-12-04 step-lock cutover: 34 rows, blocks 26448947 → 26552650, captured
 * from the live history.json before the indexer stopped tracking that minter
 * (story 109). The indexer now only serves the live lockable minter's rows.
 */
const RETIRED_MINTER_BATCH_MINTS: readonly BatchMintRow[] = retiredMinterBatchMints as BatchMintRow[];

/**
 * "Recent batch mints" under the NFT › Whale discount panel. Every batch mint is
 * Liquid Sky Phoenix. `divider` is off when the host already frames it in its own card.
 *
 * Rows = frozen retired-minter rows ∪ live `history.batchMints`, deduped on
 * `txHash:logIndex` so a pre-migration live file (which still carries the old rows)
 * never doubles them. `frozenRows` exists for tests.
 */
export default function RecentBatchMints({
  divider = true,
  frozenRows = RETIRED_MINTER_BATCH_MINTS,
}: { divider?: boolean; frozenRows?: readonly BatchMintRow[] } = {}) {
  const { history, isLoading } = useEventHistory();
  const rows = useMemo(
    () => newestFirst(dedupeRows(frozenRows, history?.batchMints ?? [])),
    [history, frozenRows]
  );
  const summary = useMemo(() => summarizeBatchMints(rows), [rows]);
  const lsp = historyNftFor(LIQUID_SKY_PHOENIX_DISPATCHER_INDEX);
  const nowMs = Date.now();

  return (
    <RecentHistorySection
      id="batch-mints"
      divider={divider}
      title="Recent batch mints"
      icon={<NftIcon image={lsp.image} size={30} />}
      subtitle={lsp.name}
      status={isLoading ? 'loading' : history ? 'ready' : 'unavailable'}
      total={rows.length}
      emptyText="No batch mints yet — history starts 18 Nov 2026"
      generatedAt={history?.generatedAt}
      summary={
        <>
          <StatTiles
            tiles={[
              { label: 'NFTs minted', value: formatCount(summary.mintedTotal) },
              { label: 'Of which free', value: formatCount(summary.freeTotal), color: FREE_GREEN },
              { label: 'Avg. discount', value: summary.batches > 0 ? `${summary.avgDiscountPercent}%` : '—' },
            ]}
          />
          {summary.firstTimestamp !== null && (
            <SummaryLine>
              {formatCount(summary.batches)} batch{summary.batches === 1 ? '' : 'es'} since{' '}
              {formatUtcDate(summary.firstTimestamp)}
            </SummaryLine>
          )}
        </>
      }
      renderRows={(visible) => {
        const shown = rows.slice(0, visible).map((r) => {
          const free = toBigInt(r.free);
          const paid = toBigInt(r.paid);
          return {
            row: r,
            free: formatCount(free),
            paid: formatCount(paid),
            total: formatCount(free + paid),
            cost: formatTokenAmount(r.paidCost, BATCH_MINT_PAYMENT_DECIMALS),
            disc: `${discountPercent(free, paid)}%`,
          };
        });
        return (
          <>
            <HistoryTable
              template={TEMPLATE}
              columns={[
                { label: 'When' },
                { label: 'Recipient' },
                { label: 'Free', align: 'right' },
                { label: 'Paid', align: 'right' },
                { label: 'Cost · USDS', align: 'right' },
                { label: 'Disc.', align: 'right' },
              ]}
            >
              {shown.map(({ row: r, free, paid, cost, disc }) => (
                <HistoryTableRow key={`${r.txHash}:${r.logIndex}`} template={TEMPLATE}>
                  <AgeLink timestamp={r.timestamp} txHash={r.txHash} nowMs={nowMs} />
                  <span className="min-w-0 truncate">
                    <AddressLink address={r.recipient} />
                  </span>
                  <span className="text-right" style={{ color: FREE_GREEN }}>
                    {free}
                  </span>
                  <span className="text-right">{paid}</span>
                  <span className="text-right">{cost}</span>
                  <span className="text-right">{disc}</span>
                </HistoryTableRow>
              ))}
            </HistoryTable>
            <HistoryCardList>
              {shown.map(({ row: r, free, total, cost, disc }) => (
                <HistoryRowCard
                  key={`${r.txHash}:${r.logIndex}`}
                  line1Left={
                    <>
                      <span className="font-semibold">{total} NFTs</span>{' '}
                      <span style={{ color: FREE_GREEN }}>· {free} free</span>
                    </>
                  }
                  line1Right={<span className="font-semibold">{cost} USDS</span>}
                  line2Left={<AddressLink address={r.recipient} />}
                  line2Right={
                    <AgeLink timestamp={r.timestamp} txHash={r.txHash} nowMs={nowMs} suffix={` · ${disc} off`} />
                  }
                />
              ))}
            </HistoryCardList>
          </>
        );
      }}
    />
  );
}
