// Pure weekly gross-yield maths: observation points, interval accrual and
// linear spreading into Monday-00:00-UTC weeks. No network, no AWS.
//
// Method (see README.md):
//   - Each strategy has observation points: its deploy (pending 0), every skim
//     transaction (the summed SurplusSkimmed amounts; pending after it is 0)
//     and every snapshot (pending = SYA.getYield at that block).
//   - The accrual over (a, b] is pendingBefore(b) − pendingAfter(a).
//   - Each interval's accrual is spread linearly by time over the weeks it
//     overlaps, in BigInt integer seconds; the last week takes the remainder
//     so the parts sum exactly.
//   - Weekly values are clamped at 0 in `usd` (a vault share-price drop can
//     make an interval negative) and kept unclamped in `rawUsd`.

export const DAY = 86_400;
export const WEEK = 7 * DAY;

/** Unix seconds of the Monday 00:00 UTC that starts the ISO week containing `ts`. */
export function weekStart(ts) {
  const day = Math.floor(ts / DAY);
  // 1970-01-01 (day 0) was a Thursday: (day + 3) % 7 is 0 on Mondays.
  const offset = (((day + 3) % 7) + 7) % 7;
  return (day - offset) * DAY;
}

/** 'YYYY-MM-DD' of a Unix-seconds instant (UTC). */
export function isoDate(ts) {
  return new Date(ts * 1000).toISOString().slice(0, 10);
}

/** BigInt token amount → USD at $1 per token unit. */
export function toUsd(amount, decimals) {
  const neg = amount < 0n;
  const abs = neg ? -amount : amount;
  const scale = 10n ** BigInt(decimals);
  const whole = abs / scale;
  const frac = abs % scale;
  const v = Number(whole) + Number(frac) / Number(scale);
  return neg ? -v : v;
}

/** Rounds a USD value to 6 decimal places (and normalises -0 to 0). */
export const roundUsd = (x) => {
  const r = Math.round(x * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
};

// Same-block ordering: the deploy comes first, then skims (by log order), and a
// snapshot (read at the end-of-block state) last.
const KIND_ORDER = { deploy: 0, skim: 1, snapshot: 2 };

/**
 * Observation points for one strategy, sorted by (block, kind, logIndex).
 * @param strategy  { key, deployBlock, deployTimestamp }
 * @param skims     rows { strategy, txHash, logIndex, blockNumber, timestamp, amount }
 * @param snapshots { block, timestamp, yields: { [key]: string } }
 */
export function observationPoints(strategy, skims, snapshots) {
  const points = [{ kind: 'deploy', block: strategy.deployBlock, t: strategy.deployTimestamp, idx: -1, value: 0n }];
  const byTx = new Map();
  for (const r of skims) {
    if (r.strategy !== strategy.key) continue;
    const k = r.txHash.toLowerCase();
    const p = byTx.get(k);
    if (p) {
      p.value += BigInt(r.amount);
      p.idx = Math.min(p.idx, r.logIndex);
    } else {
      byTx.set(k, { kind: 'skim', block: r.blockNumber, t: r.timestamp, idx: r.logIndex, value: BigInt(r.amount) });
    }
  }
  points.push(...byTx.values());
  for (const s of snapshots) {
    const y = s.yields?.[strategy.key];
    if (y === undefined || y === null) continue;
    points.push({ kind: 'snapshot', block: s.block, t: s.timestamp, idx: Number.MAX_SAFE_INTEGER, value: BigInt(y) });
  }
  return points.sort((a, b) => a.block - b.block || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.idx - b.idx);
}

// Pending yield just before / just after an observation point.
const pendingBefore = (p) => (p.kind === 'deploy' ? 0n : p.value);
const pendingAfter = (p) => (p.kind === 'snapshot' ? p.value : 0n);

/** Accrual intervals { from, to, accrued } between consecutive observation points. */
export function intervals(points) {
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    out.push({ from: a.t, to: b.t, accrued: pendingBefore(b) - pendingAfter(a) });
  }
  return out;
}

/**
 * Spreads `accrued` over (from, to] linearly by time into weeks.
 * Adds into `acc` (Map<weekStartSeconds, bigint>). A zero-length interval
 * books the whole amount in the week containing `to`. Exact: the parts sum
 * to `accrued` (the last overlapped week takes the remainder).
 */
export function spreadInterval(acc, { from, to, accrued }) {
  if (accrued === 0n) return;
  const span = to - from;
  if (span <= 0) {
    const w = weekStart(to);
    acc.set(w, (acc.get(w) ?? 0n) + accrued);
    return;
  }
  const total = BigInt(span);
  let booked = 0n;
  // (from, to]: the first second of the interval is from + 1, the last is to.
  let w = weekStart(from);
  const lastWeek = weekStart(to - 1);
  for (; w <= lastWeek; w += WEEK) {
    const overlap = Math.min(to, w + WEEK) - Math.max(from, w);
    if (overlap <= 0) continue;
    const portion = w === lastWeek ? accrued - booked : (accrued * BigInt(overlap)) / total;
    booked += portion;
    acc.set(w, (acc.get(w) ?? 0n) + portion);
  }
}

/**
 * Builds the gap-free weekly series.
 *
 * @param strategies  [{ key, decimals, deployBlock, deployTimestamp }]
 * @param skims       skim rows (all strategies)
 * @param snapshots   snapshots (all strategies)
 * @returns { weeks, knownThrough } where weeks is
 *   [{ week, usd: {key: n}, rawUsd: {key: n}, total, provisional? }]
 *   from the earliest deploy week through the week containing `knownThrough`
 *   (the latest observation of any strategy — normally the latest snapshot),
 *   which is marked provisional. No weeks after it are emitted.
 */
export function computeWeeks({ strategies, skims, snapshots }) {
  if (strategies.length === 0) return { weeks: [], knownThrough: null };
  const perKey = new Map();
  let knownThrough = -Infinity;
  for (const s of strategies) {
    const pts = observationPoints(s, skims, snapshots);
    for (const p of pts) knownThrough = Math.max(knownThrough, p.t);
    const acc = new Map();
    for (const iv of intervals(pts)) spreadInterval(acc, iv);
    perKey.set(s.key, acc);
  }
  const first = weekStart(Math.min(...strategies.map((s) => s.deployTimestamp)));
  const last = weekStart(knownThrough);
  const weeks = [];
  for (let w = first; w <= last; w += WEEK) {
    const usd = {};
    const rawUsd = {};
    let total = 0;
    for (const s of strategies) {
      const raw = roundUsd(toUsd(perKey.get(s.key).get(w) ?? 0n, s.decimals));
      rawUsd[s.key] = raw;
      usd[s.key] = Math.max(0, raw);
      total += usd[s.key];
    }
    const point = { week: isoDate(w), usd, rawUsd, total: roundUsd(total) };
    if (w === last) point.provisional = true;
    weeks.push(point);
  }
  return { weeks, knownThrough };
}
