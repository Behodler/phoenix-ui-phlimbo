// Orchestrates one gross-yield indexer run:
//   read/validate → scan SurplusSkimmed → snapshot SYA.getYield → weeks → guarded write.
// All I/O is injected (store, chain, clock), so index.mjs only wires S3 + SSM +
// viem and this module stays testable with no network and no AWS.
import { getAddress } from 'viem';
import { CHAIN_ID, EVENTS, SCAN, SCHEMA_VERSION, STRATEGIES, SYA } from './config.mjs';
import { scanRange } from './scan.mjs';
import { computeWeeks } from './weekly.mjs';

export const ARRAY_KEYS = ['strategies', 'skims', 'snapshots', 'weeks'];

/** JSON.stringify that serialises any stray bigint as a decimal string. */
export function stringifyDoc(doc) {
  return JSON.stringify(doc, (_k, v) => (typeof v === 'bigint' ? v.toString(10) : v), 2);
}

/** Static per-strategy metadata stored in the doc (deployTimestamp filled at run time). */
export function strategyMeta(s) {
  return {
    key: s.key,
    address: s.address,
    token: s.token,
    decimals: s.decimals,
    label: s.label,
    deployBlock: s.deployBlock,
    deployTimestamp: 0,
    retiredAt: null,
  };
}

/** A fresh v1 document. Each cursor starts one block before the strategy's deploy block. */
export function emptyDoc({ strategies = STRATEGIES, sya = SYA } = {}) {
  return {
    version: SCHEMA_VERSION,
    chainId: CHAIN_ID,
    generatedAt: new Date(0).toISOString(),
    sya: sya.address,
    strategies: strategies.map(strategyMeta),
    cursors: Object.fromEntries(strategies.map((s) => [s.key, s.deployBlock - 1])),
    skims: [],
    snapshots: [],
    weeks: [],
  };
}

/**
 * Validates a document read from storage. Throws on anything that is not a
 * well-formed v1 doc for this chain — the caller then aborts WITHOUT writing,
 * so a corrupted read can never wipe history.
 */
export function assertValidDoc(doc) {
  if (!doc || typeof doc !== 'object') throw new Error('yield doc is not an object');
  if (doc.version !== SCHEMA_VERSION) throw new Error(`yield doc version ${doc.version} != ${SCHEMA_VERSION}`);
  if (doc.chainId !== CHAIN_ID) throw new Error(`yield doc chainId ${doc.chainId} != ${CHAIN_ID}`);
  if (!doc.cursors || typeof doc.cursors !== 'object') throw new Error('yield doc cursors missing');
  for (const k of ARRAY_KEYS) {
    if (!Array.isArray(doc[k])) throw new Error(`yield doc ${k} is not an array`);
  }
  for (const s of doc.strategies) {
    if (!Number.isInteger(doc.cursors[s.key])) throw new Error(`yield doc cursor ${s.key} missing`);
  }
  return doc;
}

/** The write guard: throws if `skims` or `snapshots` in `next` are shorter than in `prev`. */
export function assertNoShrink(prev, next) {
  for (const k of ['skims', 'snapshots']) {
    if (next[k].length < prev[k].length) throw new Error(`refusing to write: ${k} would shrink ${prev[k].length} → ${next[k].length}`);
  }
}

export const rowKey = (row) => `${row.txHash.toLowerCase()}:${row.logIndex}`;
const compareRows = (a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex;

/**
 * Merges new skim rows into existing ones. Dedupe key is txHash:logIndex (a log
 * index is unique within a tx, so this is unique across strategies too); an
 * existing row always wins. Sorted by (blockNumber, logIndex). Returns { rows, added }.
 */
export function mergeRows(existing, incoming) {
  const seen = new Map(existing.map((r) => [rowKey(r), r]));
  let added = 0;
  for (const r of incoming) {
    const k = rowKey(r);
    if (!seen.has(k)) {
      seen.set(k, r);
      added++;
    }
  }
  return { rows: [...seen.values()].sort(compareRows), added };
}

/** Decoded SurplusSkimmed log → schema row. */
export function skimRow(key, log, timestamp) {
  return {
    strategy: key,
    txHash: log.transactionHash,
    logIndex: Number(log.logIndex),
    blockNumber: Number(log.blockNumber),
    timestamp,
    client: getAddress(log.args.client),
    withdrawer: getAddress(log.args.withdrawer),
    amount: BigInt(log.args.amount).toString(10),
  };
}

/**
 * @param store  { read(): Promise<object|null> — null ONLY for a missing object (404); throws otherwise
 *                 write(doc): Promise<void> }
 * @param chain  { finalizedBlock(): Promise<number>
 *                 getLogs({ address, event, fromBlock, toBlock }): Promise<DecodedLog[]>
 *                 blockTimestamp(n): Promise<number>
 *                 yieldStrategies(block): Promise<string[]>
 *                 getYield(strategy, block): Promise<bigint|null> — null when the SYA
 *                   reverts StrategyNotRegistered; throws on any other failure }
 * @param remainingMs  () => number (Lambda context.getRemainingTimeInMillis)
 * @param log          (msg) => void
 * @param now          () => Date
 * @param scan         overrides for SCAN (tests)
 * @param strategies   overrides for STRATEGIES (tests)
 */
export async function runIndexer({
  store,
  chain,
  remainingMs,
  log = console.log,
  now = () => new Date(),
  scan = SCAN,
  strategies = STRATEGIES,
  sya = SYA,
}) {
  // 1. Read. Any failure other than "not found" aborts the run without writing.
  const read = await store.read();
  const prev = read ? assertValidDoc(read) : emptyDoc({ strategies, sya });
  log(
    read
      ? `read yield.json: ${prev.skims.length} skims, ${prev.snapshots.length} snapshots, cursors ${JSON.stringify(prev.cursors)}`
      : 'yield.json not found; starting from deploy blocks',
  );
  const doc = structuredClone(prev);

  // 1a. Pinned strategies missing from a stored doc (a future config addition) are added.
  for (const s of strategies) {
    if (!doc.strategies.some((d) => d.key === s.key)) {
      doc.strategies.push(strategyMeta(s));
      doc.cursors[s.key] = s.deployBlock - 1;
      log(`added strategy ${s.key} to the doc`);
    }
  }

  const tsCache = new Map();
  const ts = async (n) => {
    if (!tsCache.has(n)) tsCache.set(n, await chain.blockTimestamp(n));
    return tsCache.get(n);
  };
  for (const s of doc.strategies) {
    if (!s.deployTimestamp) s.deployTimestamp = await ts(s.deployBlock);
  }

  // 2. Reorg-safe upper bound.
  const toBlock = await chain.finalizedBlock();
  log(`finalized block ${toBlock}`);

  // 2a. Drift check against the live registry: warn only, never change behaviour.
  try {
    const live = (await chain.yieldStrategies(toBlock)).map((a) => a.toLowerCase());
    const pinned = doc.strategies.filter((s) => !s.retiredAt).map((s) => s.address.toLowerCase());
    const extra = live.filter((a) => !pinned.includes(a));
    const missing = pinned.filter((a) => !live.includes(a));
    if (extra.length || missing.length) {
      log(`WARN SYA getYieldStrategies differs from the pinned set: unpinned ${JSON.stringify(extra)}, not registered ${JSON.stringify(missing)}`);
    }
  } catch (err) {
    log(`WARN could not read SYA getYieldStrategies: ${err?.shortMessage ?? err?.message ?? err}`);
  }

  // 3. Scan SurplusSkimmed per strategy. No withdrawer filter: every skim on
  // these strategies is realised gross yield, whoever performed it.
  const shouldStop = () => remainingMs() < scan.reserveMs;
  const stats = {};
  for (const s of doc.strategies) {
    const res = await scanRange({
      fromBlock: doc.cursors[s.key] + 1,
      toBlock,
      initialChunk: scan.initialChunk,
      minChunk: scan.minChunk,
      maxChunk: scan.maxChunk,
      shouldStop,
      log: (m) => log(`[${s.key}] ${m}`),
      fetchChunk: (f, t) => chain.getLogs({ address: s.address, event: EVENTS.surplusSkimmed, fromBlock: f, toBlock: t }),
    });
    try {
      const rows = [];
      for (const l of res.items) rows.push(skimRow(s.key, l, await ts(Number(l.blockNumber))));
      const { rows: merged, added } = mergeRows(doc.skims, rows);
      doc.skims = merged;
      // A cursor advances only once enrichment succeeded.
      doc.cursors[s.key] = Math.max(doc.cursors[s.key], res.lastScanned);
      stats[s.key] = { added, stoppedBy: res.stoppedBy, cursor: doc.cursors[s.key] };
    } catch (err) {
      log(`[${s.key}] enrichment failed, cursor not advanced: ${err?.message ?? err}`);
      stats[s.key] = { added: 0, stoppedBy: 'enrich-error', cursor: doc.cursors[s.key] };
    }
  }

  // 4. Snapshot pending yield at toBlock — only when every cursor reached it, so
  // the logs and the reads share one block, and only once per block.
  let snapshot = null;
  const active = doc.strategies.filter((s) => !s.retiredAt);
  const allAtHead = doc.strategies.every((s) => doc.cursors[s.key] >= toBlock);
  const lastSnap = doc.snapshots.at(-1);
  if (!allAtHead) {
    log(`no snapshot: cursors short of ${toBlock} (${JSON.stringify(doc.cursors)}); the next run catches up`);
  } else if (lastSnap && lastSnap.block >= toBlock) {
    log(`no snapshot: block ${toBlock} already snapshotted`);
  } else if (active.length === 0) {
    log('no snapshot: every strategy is retired');
  } else {
    const yields = {};
    let failed = false;
    for (const s of active) {
      try {
        const y = await chain.getYield(s.address, toBlock);
        if (y === null) {
          s.retiredAt = { block: toBlock, timestamp: await ts(toBlock) };
          log(`WARN strategy ${s.key} (${s.address}) is no longer registered on the SYA: marked retired, history kept, no more snapshots (strategy migrated — checkpointing is future work)`);
        } else {
          yields[s.key] = BigInt(y).toString(10);
        }
      } catch (err) {
        failed = true;
        log(`WARN getYield(${s.key}) failed, no snapshot this run: ${err?.shortMessage ?? err?.message ?? err}`);
      }
    }
    if (!failed && Object.keys(yields).length > 0) {
      snapshot = { block: toBlock, timestamp: await ts(toBlock), yields };
      doc.snapshots.push(snapshot);
      log(`snapshot at ${toBlock}: ${JSON.stringify(yields)}`);
    }
  }

  // 5. Weeks are derived data: recomputed in full from skims + snapshots.
  doc.weeks = computeWeeks({ strategies: doc.strategies, skims: doc.skims, snapshots: doc.snapshots }).weeks;

  // 6. Write only if something changed, and never a smaller doc than we read.
  assertNoShrink(prev, doc);
  const added = Object.values(stats).reduce((n, s) => n + s.added, 0);
  const cursorMoved = Object.keys(doc.cursors).some((k) => doc.cursors[k] !== prev.cursors[k]);
  const metaChanged = JSON.stringify(doc.strategies) !== JSON.stringify(prev.strategies);
  let wrote = false;
  if (added > 0 || cursorMoved || snapshot || metaChanged || !read) {
    doc.generatedAt = now().toISOString();
    await store.write(doc);
    wrote = true;
  }
  const summary = {
    toBlock,
    wrote,
    added,
    snapshot: snapshot ? snapshot.block : null,
    counts: { skims: doc.skims.length, snapshots: doc.snapshots.length, weeks: doc.weeks.length },
    cursors: doc.cursors,
    retired: doc.strategies.filter((s) => s.retiredAt).map((s) => s.key),
    stats,
  };
  log(`summary ${JSON.stringify(summary)}`);
  return { summary, doc };
}
