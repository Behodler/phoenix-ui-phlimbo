import { fmt } from './uniV2Math';

/** Where a "Happening now" item takes the user. */
export type HappeningTarget = 'whale-discount' | 'bonfire' | 'annihilate' | 'harvest';

export interface HappeningItem {
  target: HappeningTarget;
  title: string;
  text: string;
  /** Open to act on right now, as opposed to building up or simply informative. */
  active: boolean;
}

/** Live figures. A field is undefined when it could not be read, and its item is then left out. */
export interface HappeningReads {
  whale?: { free: number; total: number; percent: number; paused: boolean; lockedOut: boolean };
  /** Human Antimatter units. `max` is null when the contract sets no cap. */
  bonfire?: { amount: number; perDay: number; max: number | null; paused: boolean };
  /** Symbols of the stablecoins that earn the boost now. */
  boost?: { percent: number; stables: string[]; paused: boolean };
  /** Protocol yield waiting to be harvested, USD. */
  yieldUsd?: number;
}

const DAY_HOURS = 24;

function timeLeft(days: number): string {
  const hours = Math.max(1, Math.ceil(days * DAY_HOURS));
  if (hours < DAY_HOURS) return `${hours}h`;
  const rest = hours % DAY_HOURS;
  return `${Math.floor(hours / DAY_HOURS)}d${rest > 0 ? ` ${rest}h` : ''}`;
}

/**
 * Turn the reads into strip items, in a fixed order. No profit is claimed for a
 * harvest: that needs a gas estimate, which the Forge tab does when opened.
 */
export function happeningItems({ whale, bonfire, boost, yieldUsd }: HappeningReads): HappeningItem[] {
  const items: HappeningItem[] = [];

  if (whale) {
    const active = whale.free > 0 && !whale.paused && !whale.lockedOut;
    items.push({
      target: 'whale-discount',
      title: 'Whale Discount',
      active,
      text: whale.paused
        ? 'Paused'
        : active
          ? `Batch of ${whale.total} at ${whale.percent}% off`
          : whale.lockedOut
            ? 'Held for another wallet right now'
            : 'Building up to the next batch',
    });
  }

  if (bonfire) {
    const { amount, perDay, max, paused } = bonfire;
    const amountText = `${fmt(amount, amount < 10 ? 2 : 0)} Antimatter`;
    const off = paused || perDay <= 0;
    const full = max !== null && amount >= max;
    items.push({
      target: 'bonfire',
      title: 'NFT Bonfire',
      active: !off && max !== null && amount >= max / 2,
      text: off
        ? paused ? 'Paused' : 'Off right now'
        : max === null
          ? `${amountText} for one NFT`
          : full
            ? `${amountText}, full`
            : `${amountText}, full in ${timeLeft((max - amount) / perDay)}`,
    });
  }

  if (boost) {
    const active = !boost.paused && boost.stables.length > 0 && boost.percent > 0;
    items.push({
      target: 'annihilate',
      title: 'Antimatter boost',
      active,
      text: active ? `+${boost.percent}% phUSD with ${boost.stables.join(' or ')}` : 'Off right now',
    });
  }

  if (yieldUsd !== undefined) {
    items.push({ target: 'harvest', title: 'Harvest Yield', active: false, text: `$${fmt(yieldUsd, 2)} of yield waiting` });
  }
  return items;
}
