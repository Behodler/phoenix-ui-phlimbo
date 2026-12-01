// Orchestrates one TVL run. All I/O is injected (store, chain, DefiLlama fetch, clock), so
// index.mjs only wires S3 + viem and this module stays testable.
//
// tvl.json (schema v1):
//   { version: 1, chainId: 1, generatedAt, days: Snapshot[], defillama: { date, usd }[] }
// `days` holds one snapshot per UTC day, sorted by date. A later run on the same day replaces
// that day's snapshot (the latest reading wins). Days are never removed.
import { BACKFILL_FLOOR, CHAIN_ID, RESERVE_MS, SCHEMA_VERSION } from './config.mjs';
import { buildCalls, computeSnapshot, isOptional } from './snapshot.mjs';

const DAY = 86_400;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const emptyDoc = () => ({
  version: SCHEMA_VERSION,
  chainId: CHAIN_ID,
  generatedAt: null,
  days: [],
  defillama: [],
});

/** Rejects a stored doc this code does not understand, so a run never overwrites it blindly. */
export function assertValidDoc(doc) {
  if (!doc || typeof doc !== 'object') throw new Error('tvl.json: not an object');
  if (doc.version !== SCHEMA_VERSION) throw new Error(`tvl.json: version ${doc.version}, expected ${SCHEMA_VERSION}`);
  if (doc.chainId !== CHAIN_ID) throw new Error(`tvl.json: chainId ${doc.chainId}, expected ${CHAIN_ID}`);
  if (!Array.isArray(doc.days)) throw new Error('tvl.json: days is not an array');
  return { ...emptyDoc(), ...doc, defillama: Array.isArray(doc.defillama) ? doc.defillama : [] };
}

/** Inserts or replaces the snapshot for its date; returns a new, date-sorted array. */
export function upsertDay(days, snap) {
  const rest = days.filter((d) => d.date !== snap.date);
  return [...rest, snap].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** DefiLlama's /protocol response → one { date, usd } per UTC day (its default TVL only). */
export function parseDefillama(json) {
  const series = json?.chainTvls?.Ethereum?.tvl ?? json?.tvl;
  if (!Array.isArray(series)) throw new Error('DefiLlama: no tvl series');
  const byDate = new Map();
  for (const p of series) {
    const t = Number(p?.date);
    const usd = Number(p?.totalLiquidityUSD);
    if (!Number.isFinite(t) || !Number.isFinite(usd)) continue;
    byDate.set(new Date(t * 1000).toISOString().slice(0, 10), Math.round(usd * 100) / 100);
  }
  return [...byDate].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, usd]) => ({ date, usd }));
}

/** Every UTC date from `from` to `to` inclusive (both YYYY-MM-DD). */
export function dateRange(from, to) {
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to)) throw new Error('backfill: dates must be YYYY-MM-DD');
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY * 1000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

// A backfilled day is only kept if these reads succeeded. Both contracts have existed since
// long before Phoenix, so a failure means the RPC is not an archive node for that block and
// the whole day would be garbage.
const ARCHIVE_CANARIES = ['sUSDS.rate', 'eth.reserves'];

/**
 * @param store   { read(): Promise<object|null>  (null ONLY when the object does not exist)
 *                  write(doc): Promise<void> }
 * @param chain   { latestBlock(): Promise<{ block, timestamp }>
 *                  blockAtOrBefore(ts): Promise<{ block, timestamp }>
 *                  read(calls, block): Promise<Record<key, value | null>> }
 * @param fetchDefillama  () => Promise<{ date, usd }[]>
 * @param event   Lambda event. `{ backfill: { from, to, overwrite? } }` adds past days.
 */
export async function runTvl({
  store,
  chain,
  fetchDefillama,
  event = {},
  remainingMs = () => Infinity,
  log = console.log,
  now = () => new Date(),
}) {
  const read = await store.read(); // any error other than "not found" aborts without writing
  const doc = read ? assertValidDoc(read) : emptyDoc();
  log(read ? `read tvl.json: ${doc.days.length} days` : 'tvl.json not found; starting empty');

  const calls = buildCalls();
  const summary = { live: null, backfilled: [], skipped: [], defillama: 'kept' };

  // 1. Today's snapshot. Strict: any failed read of a live contract aborts the snapshot (the
  //    next run retries). Reads of retired contracts are optional and count as zero.
  const at = await chain.latestBlock();
  const results = await chain.read(calls, at.block);
  const failed = calls
    .map((c) => c.key)
    .filter((k) => !isOptional(k) && (results[k] === null || results[k] === undefined));
  if (failed.length) {
    log(`live snapshot skipped, ${failed.length} reads failed: ${failed.slice(0, 5).join(', ')}`);
    summary.live = { skipped: true, failed: failed.length };
  } else {
    const snap = computeSnapshot(results, at);
    doc.days = upsertDay(doc.days, snap);
    summary.live = { date: snap.date, block: snap.block, headline: snap.totals.headline };
    log(`live ${snap.date} @${snap.block}: headline $${snap.totals.headline}`);
  }

  // 2. Optional backfill, one reading per day at the last block of that UTC day.
  if (event?.backfill) {
    const today = now().toISOString().slice(0, 10);
    const { from = BACKFILL_FLOOR, to = today, overwrite = false } = event.backfill;
    const have = new Set(doc.days.map((d) => d.date));
    for (const date of dateRange(from < BACKFILL_FLOOR ? BACKFILL_FLOOR : from, to)) {
      if (date >= today) continue; // today is the live snapshot's
      if (have.has(date) && !overwrite) continue;
      if (remainingMs() < RESERVE_MS) {
        log(`backfill stopped at ${date}: out of time (re-invoke to continue)`);
        summary.stoppedAt = date;
        break;
      }
      const endOfDay = Date.parse(`${date}T00:00:00Z`) / 1000 + DAY - 1;
      const blk = await chain.blockAtOrBefore(endOfDay);
      const res = await chain.read(calls, blk.block);
      if (ARCHIVE_CANARIES.some((k) => res[k] === null || res[k] === undefined)) {
        log(`backfill ${date}: base reads failed at block ${blk.block} (archive RPC needed); skipped`);
        summary.skipped.push(date);
        continue;
      }
      // Contracts deployed later than this day read as failures; they count as 0 and the day
      // carries a `partial` list naming them.
      const snap = computeSnapshot(res, blk);
      snap.date = date; // the last block of a day can sit a few seconds into it; pin the label
      doc.days = upsertDay(doc.days, snap);
      summary.backfilled.push(date);
    }
    log(`backfill: ${summary.backfilled.length} days written, ${summary.skipped.length} skipped`);
  }

  // 3. DefiLlama's own series, fetched here so visitors' browsers never call DefiLlama.
  try {
    const series = await fetchDefillama();
    if (series.length) {
      doc.defillama = series;
      summary.defillama = `${series.length} points`;
    }
  } catch (err) {
    log(`DefiLlama fetch failed, previous series kept: ${err?.message ?? err}`);
  }

  const changed = summary.live?.date || summary.backfilled.length || summary.defillama !== 'kept';
  if (!changed) {
    log('nothing new; tvl.json not written');
    return { ...summary, written: false };
  }
  doc.generatedAt = now().toISOString();
  await store.write(doc);
  return { ...summary, written: true, days: doc.days.length };
}

/**
 * Binary search for the last block at or before `ts`. `getTimestamp(n)` returns block n's
 * timestamp. Starts from an estimate at 12 s per block, so it usually needs ~15 lookups.
 */
export async function findBlockAtOrBefore(ts, latest, getTimestamp) {
  if (ts >= latest.timestamp) return latest;
  let lo = Math.max(0, latest.block - Math.ceil((latest.timestamp - ts) / 12) - 7200);
  let hi = latest.block;
  let loTs = await getTimestamp(lo);
  while (loTs > ts && lo > 0) {
    // the estimate overshot (slow blocks); step back further
    hi = lo;
    lo = Math.max(0, lo - 50_000);
    loTs = await getTimestamp(lo);
  }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    const t = await getTimestamp(mid);
    if (t <= ts) {
      lo = mid;
      loTs = t;
    } else hi = mid;
  }
  return { block: lo, timestamp: loTs };
}
