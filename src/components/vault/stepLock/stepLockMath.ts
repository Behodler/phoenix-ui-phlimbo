import { STEP_INTERVAL_SECS, STEP_LOCK_KINDS, type KindCounts, type StepLockKind } from '../../../data/stepLockMockData';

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

/** Seconds until step `n` arrives, given `filled` steps already arrived. */
export const untilFill = (n: number, filled: number, secsToNextStep: number): number =>
  n <= filled ? 0 : secsToNextStep + (n - filled - 1) * STEP_INTERVAL_SECS;

/** Tile ETA text: `arrived`, `<1h`, `≈5h`, `≈1d 3h`. */
export const eta = (s: number): string => {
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

/** The selected kind burned on a new lock: the cheapest kind with a count above zero. */
export const cheapestSelectedKind = (counts: KindCounts): StepLockKind | undefined =>
  STEP_LOCK_KINDS.filter((k) => counts[k.id] > 0).sort((a, b) => a.price - b.price)[0];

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
  secsToNextStep: number,
): StepTile[] => {
  const out: StepTile[] = [];
  for (let i = 1; i <= n + 1; i++) {
    const kind: TileKind = i > n ? 'lapses' : i <= filled ? 'arrived' : 'pending';
    out.push({
      n: i,
      kind,
      label: kind === 'lapses' ? 'lock lapses' : kind === 'arrived' ? 'arrived' : pendingLabel,
      eta: eta(untilFill(i, filled, secsToNextStep)),
    });
  }
  return out;
};
