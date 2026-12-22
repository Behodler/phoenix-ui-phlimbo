/** A dated protocol event marked on the History chart. */
export interface Milestone {
  id: string;
  /** Mainnet date, `YYYY-MM-DD` (UTC). */
  date: string;
  title: string;
  blurb: string;
}

/**
 * Oldest first; the position in this list is the number shown on the chart. To mark a new
 * event, append it here with the day it went live on mainnet.
 */
export const MILESTONES: Milestone[] = [
  {
    id: 'stable-staker',
    date: '2026-09-23',
    title: 'Stable Staker pays Antimatter',
    blurb: 'Stake USDC, USDe or DOLA and earn Antimatter, which annihilates with your deposit into phUSD.',
  },
  {
    id: 'uniswap',
    date: '2026-10-23',
    title: 'phUSD moves to Uniswap',
    blurb: 'phUSD liquidity moved to a Uniswap pool, with swaps and liquidity in the Market tab.',
  },
  {
    id: 'bonfire',
    date: '2026-11-10',
    title: 'NFT Bonfire',
    blurb: 'Burn one Phoenix NFT to take all the Antimatter built up since the last burn.',
  },
  {
    id: 'whale-discount',
    date: '2026-11-18',
    title: 'Whale Discount',
    blurb: 'Protocol income builds a fund that opens batches of Liquid Sky Phoenix NFTs at a discount.',
  },
  {
    id: 'boost',
    date: '2026-11-23',
    title: 'Antimatter boost',
    blurb: 'Annihilating Antimatter with USDe started paying extra phUSD.',
  },
  {
    id: 'step-lock',
    date: '2026-12-04',
    title: 'Step lock',
    blurb: 'Use EYE, SCX and Flax NFTs to lock the next Whale Discount batch for yourself.',
  },
];

/** Height of one row of markers, and the least distance between two centres in a row. */
export const MARKER_ROW_H = 20;
export const MARKER_GAP = 20;

export interface PlacedMarker {
  milestone: Milestone;
  /** 1-based position in MILESTONES, so a marker keeps its number when the range narrows. */
  number: number;
  cx: number;
  /** 0 is the row nearest the plot. */
  row: number;
}

/** Places each marker in the lowest row where it does not touch the one before it. */
export function layoutMarkers(milestones: Milestone[], x: (date: string) => number): PlacedMarker[] {
  const lastInRow: number[] = [];
  return milestones.map((milestone) => {
    const cx = x(milestone.date);
    let row = lastInRow.findIndex((prev) => cx - prev >= MARKER_GAP);
    if (row < 0) row = lastInRow.length;
    lastInRow[row] = cx;
    return { milestone, number: milestoneNumber(milestone.id), cx, row };
  });
}

export const milestoneNumber = (id: string) => MILESTONES.findIndex((m) => m.id === id) + 1;
