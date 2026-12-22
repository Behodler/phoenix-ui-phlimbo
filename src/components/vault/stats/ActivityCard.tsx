import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import SegmentedControl from '../../ui/SegmentedControl';
import { ANTIMATTER_DISPLAY_NAME } from '../../../data/antimatterData';
import { RETIRED_MINTER_BATCH_MINTS } from '../../../data/history/retiredBatchMints';
import { useEventHistory } from '../../../hooks/useEventHistory';
import type { EventHistory } from '../../../hooks/useEventHistory';
import { AddressLink, AgeLink, NftIcon, StatTiles } from '../history/RecentHistorySection';
import {
  ANTIMATTER_COLOR,
  ANTIMATTER_DECIMALS,
  BONFIRE_COLOR,
  FREE_GREEN,
  PHUSD_DECIMALS,
  annihilationPhUSDOut,
  formatAge,
  formatCount,
  formatStable,
  formatTokenAmount,
  summarizeAnnihilations,
  summarizeBatchMints,
  toBigInt,
} from '../history/historyFormat';
import { LIQUID_SKY_PHOENIX_DISPATCHER_INDEX, historyNftFor } from '../history/historyNfts';
import { allBatchMints, buildActivity } from './activity';
import type { ActivityFilter, ActivityItem } from './activity';

/** Rows shown at first, and added per "Show more". */
const PAGE = 6;

/** Icon for an annihilation, which has no NFT art. */
function AnnihilationIcon() {
  return (
    <span
      aria-hidden="true"
      className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[9px] bg-pxusd-teal-600 text-lg"
      style={{ color: ANTIMATTER_COLOR }}
    >
      ✦
    </span>
  );
}

function describe(item: ActivityItem, tokens: EventHistory['tokens']): { icon: ReactNode; title: string; value: ReactNode; who: string } {
  switch (item.kind) {
    case 'burn': {
      const nft = historyNftFor(item.row.tokenId);
      return {
        icon: <NftIcon image={nft.image} size={36} />,
        title: `Burned ${nft.name}`,
        value: (
          <span style={{ color: BONFIRE_COLOR }}>
            {formatTokenAmount(item.row.payout, ANTIMATTER_DECIMALS)} {ANTIMATTER_DISPLAY_NAME}
          </span>
        ),
        who: item.row.burner,
      };
    }
    case 'annihilation':
      return {
        icon: <AnnihilationIcon />,
        title: `Annihilated ${formatTokenAmount(item.row.amount, ANTIMATTER_DECIMALS)} ${ANTIMATTER_DISPLAY_NAME} with ${formatStable(tokens, item.row).symbol}`,
        value: (
          <span style={{ color: ANTIMATTER_COLOR }}>
            {formatTokenAmount(annihilationPhUSDOut(item.row), PHUSD_DECIMALS)} phUSD
          </span>
        ),
        who: item.row.user,
      };
    case 'mint': {
      const nft = historyNftFor(LIQUID_SKY_PHOENIX_DISPATCHER_INDEX);
      const free = toBigInt(item.row.free);
      const count = free + toBigInt(item.row.paid);
      return {
        icon: <NftIcon image={nft.image} size={36} />,
        title: `Minted ${formatCount(count)} ${nft.name} at the Whale Discount`,
        value: <span style={{ color: FREE_GREEN }}>{formatCount(free)} free</span>,
        who: item.row.recipient,
      };
    }
  }
}

/**
 * Stats tab: running totals and one combined feed of NFT burns, Antimatter annihilations and
 * Whale Discount mints, from `/history.json` (the file behind the Recent… sections elsewhere).
 */
export default function ActivityCard() {
  const { history, isLoading } = useEventHistory();
  const [filter, setFilterState] = useState<ActivityFilter>('all');
  const [visible, setVisible] = useState(PAGE);
  const setFilter = (f: ActivityFilter) => {
    setFilterState(f);
    setVisible(PAGE);
  };

  const items = useMemo(() => (history ? buildActivity(history, RETIRED_MINTER_BATCH_MINTS) : []), [history]);
  const totals = useMemo(
    () =>
      history && {
        burns: history.bonfireBurns.length,
        annihilated: summarizeAnnihilations(history.annihilations).antimatterRaw,
        minted: summarizeBatchMints(allBatchMints(history, RETIRED_MINTER_BATCH_MINTS)).mintedTotal,
      },
    [history],
  );
  const shown = filter === 'all' ? items : items.filter((i) => i.kind === filter);
  const nowMs = Date.now();
  const updatedSec = history ? Date.parse(history.generatedAt) / 1000 : NaN;

  return (
    <div className="rounded-xl border border-border p-5" data-testid="activity-card">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-sm font-semibold text-foreground">Activity</div>
        {Number.isFinite(updatedSec) && (
          <div className="text-xs text-muted-foreground">Updated {formatAge(updatedSec, nowMs)}</div>
        )}
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading activity…</p>
      ) : !history || !totals ? (
        <p className="text-sm text-muted-foreground">Activity is not available right now.</p>
      ) : (
        <>
          <StatTiles
            tiles={[
              { label: 'NFTs burned', value: formatCount(totals.burns), color: BONFIRE_COLOR },
              {
                label: `${ANTIMATTER_DISPLAY_NAME} annihilated`,
                value: formatCount(totals.annihilated / 10n ** BigInt(ANTIMATTER_DECIMALS)), // whole units, so it fits a phone
                color: ANTIMATTER_COLOR,
              },
              { label: 'Whale Discount NFTs', value: formatCount(totals.minted), color: FREE_GREEN },
            ]}
          />
          <div className="my-3 max-w-full overflow-x-auto">
            <SegmentedControl<ActivityFilter>
              ariaLabel="Activity type"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'burn', label: 'Burns' },
                { value: 'annihilation', label: 'Annihilations' },
                { value: 'mint', label: 'Mints' },
              ]}
            />
          </div>
          {shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing here yet.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {shown.slice(0, visible).map((item) => {
                const d = describe(item, history.tokens);
                return (
                  <div
                    key={`${item.row.txHash}:${item.row.logIndex}`}
                    className="flex items-center gap-2.5 rounded-[10px] bg-pxusd-teal-700 px-3 py-2.5"
                    data-testid="activity-row"
                  >
                    {d.icon}
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      {/* On a phone the amount drops under the title instead of cutting it off. */}
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[14px]">
                        <span className="text-foreground">{d.title}</span>
                        <span className="font-semibold tabular-nums">{d.value}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
                        <AddressLink address={d.who} />
                        <AgeLink timestamp={item.row.timestamp} txHash={item.row.txHash} nowMs={nowMs} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {visible < shown.length && (
            <button
              type="button"
              onClick={() => setVisible((v) => v + PAGE)}
              className="mt-2 min-h-[44px] text-[13px] text-pxusd-orange-300 hover:underline"
            >
              Show more
            </button>
          )}
        </>
      )}
    </div>
  );
}
