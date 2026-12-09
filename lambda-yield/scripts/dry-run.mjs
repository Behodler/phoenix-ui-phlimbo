#!/usr/bin/env node
// Local, READ-ONLY check of the gross-yield indexer against mainnet.
//
// Runs runIndexer with an in-memory store (nothing is written anywhere: no S3,
// no AWS) against $RPC_URL if set, otherwise tenderly, with the public
// fallbacks behind it. Prints: skim counts per strategy, total realised and
// pending USD per strategy, the last 6 weeks, and whether a snapshot was taken.
//
// Usage (from lambda-yield/ or the repo root):
//   node lambda-yield/scripts/dry-run.mjs
//   RPC_URL=https://… node lambda-yield/scripts/dry-run.mjs   # URL is never printed
//   TIME_BUDGET_MS=600000 node lambda-yield/scripts/dry-run.mjs
import { createPublicClient, fallback, http } from 'viem';
import { mainnet } from 'viem/chains';
import { makeChain } from '../lib/chain.mjs';
import { FALLBACK_RPC_URLS } from '../lib/config.mjs';
import { runIndexer } from '../lib/indexer.mjs';
import { hostOf, makeSafeLog, makeSanitizer } from '../lib/rpc.mjs';
import { toUsd } from '../lib/weekly.mjs';

const secret = process.env.RPC_URL?.trim() || null;
const urls = secret ? [secret, ...FALLBACK_RPC_URLS] : [...FALLBACK_RPC_URLS];
const sanitize = makeSanitizer(secret ? [secret] : []);
const verbose = process.env.VERBOSE === '1';
const log = makeSafeLog((m) => {
  if (verbose || m.startsWith('WARN') || m.startsWith('no snapshot') || m.startsWith('snapshot')) console.log(m);
}, sanitize);

console.log(`RPC order: ${urls.map(hostOf).join(' → ')}`);
const client = createPublicClient({
  chain: mainnet,
  batch: { multicall: false },
  transport: fallback(
    urls.map((url) => http(url, { timeout: 30_000, retryCount: 1, retryDelay: 500 })),
    { retryCount: 0 },
  ),
});

const budget = Number(process.env.TIME_BUDGET_MS ?? 900_000);
const started = Date.now();
let stored = null;
const store = {
  read: async () => (stored ? JSON.parse(JSON.stringify(stored)) : null),
  write: async (d) => {
    stored = JSON.parse(JSON.stringify(d));
  },
};

try {
  const { summary, doc } = await runIndexer({
    store,
    chain: makeChain(client),
    remainingMs: () => budget - (Date.now() - started),
    log,
  });
  console.log(`\nfinalized block ${summary.toBlock}; cursors ${JSON.stringify(summary.cursors)}`);
  console.log(`snapshot taken: ${summary.snapshot !== null ? `yes, at block ${summary.snapshot}` : 'no'}`);
  const snap = doc.snapshots.at(-1);
  console.log('\nstrategy        skim txs  events  realised USD   pending USD   realised+pending   weeks sum (clamped)');
  for (const s of doc.strategies) {
    const rows = doc.skims.filter((r) => r.strategy === s.key);
    const txs = new Set(rows.map((r) => r.txHash.toLowerCase())).size;
    const realised = toUsd(rows.reduce((n, r) => n + BigInt(r.amount), 0n), s.decimals);
    const pending = snap?.yields?.[s.key] !== undefined ? toUsd(BigInt(snap.yields[s.key]), s.decimals) : 0;
    const weeksSum = doc.weeks.reduce((n, w) => n + w.usd[s.key], 0);
    console.log(
      `${s.label.padEnd(15)} ${String(txs).padStart(8)} ${String(rows.length).padStart(7)} ${realised.toFixed(2).padStart(13)} ${pending.toFixed(2).padStart(13)} ${(realised + pending).toFixed(2).padStart(18)} ${weeksSum.toFixed(2).padStart(20)}`,
    );
  }
  console.log(`\nweeks: ${doc.weeks.length} (${doc.weeks[0]?.week} → ${doc.weeks.at(-1)?.week}); last 6:`);
  for (const w of doc.weeks.slice(-6)) {
    const parts = doc.strategies.map((s) => `${s.key} ${w.usd[s.key].toFixed(2)}`).join('  ');
    console.log(`  ${w.week}  ${parts}  total ${w.total.toFixed(2)}${w.provisional ? '  (provisional)' : ''}`);
  }
  const withdrawers = {};
  for (const r of doc.skims) withdrawers[r.withdrawer] = (withdrawers[r.withdrawer] ?? 0) + 1;
  console.log(`\nskim events by withdrawer: ${JSON.stringify(withdrawers)}`);
} catch (err) {
  console.error(`dry run failed: ${sanitize(err?.message ?? String(err))}`);
  process.exitCode = 1;
}
