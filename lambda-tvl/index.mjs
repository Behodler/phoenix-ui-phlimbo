// phusd-tvl-snapshot — scheduled (weekly) Lambda.
//
// Reads Phoenix TVL from Ethereum mainnet in one multicall, appends (or replaces) today's
// snapshot in s3://$BUCKET/$OBJECT_KEY (tvl.json, schema v1), and embeds DefiLlama's own TVL
// series alongside it so the website never has to call DefiLlama from visitors' browsers.
// Read-only against the chain: eth_call, eth_getBlockByNumber. See README.md.
//
// Event:
//   {}                                              today's snapshot (the schedule sends this)
//   { "backfill": { "from": "2026-10-23", "to": "2026-11-29", "overwrite": false } }
//                                                   also fill past days (needs an archive RPC)
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createPublicClient, fallback, http } from 'viem';
import { mainnet } from 'viem/chains';
import { ABI, DEFAULT_RPC_URLS } from './lib/config.mjs';
import { findBlockAtOrBefore, parseDefillama, runTvl } from './lib/tvl.mjs';

const BUCKET = process.env.BUCKET ?? 'phusd.behodler.io';
const OBJECT_KEY = process.env.OBJECT_KEY ?? 'tvl.json';
const DEFILLAMA_URL = process.env.DEFILLAMA_URL ?? 'https://api.llama.fi/protocol/phoenix-protocol';
const RPC_URLS = (process.env.RPC_URLS ?? DEFAULT_RPC_URLS.join(','))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const s3 = new S3Client({});
const client = createPublicClient({
  chain: mainnet,
  batch: { multicall: false },
  transport: fallback(
    RPC_URLS.map((url) => http(url, { timeout: 20_000, retryCount: 1, retryDelay: 500 })),
    { retryCount: 0 },
  ),
});

// bigints → strings would lose nothing here: every number in a snapshot is already a JS number.
const stringify = (doc) => JSON.stringify(doc);

const store = {
  async read() {
    try {
      const out = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: OBJECT_KEY }));
      return JSON.parse(await out.Body.transformToString()); // parse error throws → nothing written
    } catch (err) {
      if (err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  },
  async write(doc) {
    await s3.send(
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: OBJECT_KEY,
        Body: stringify(doc),
        ContentType: 'application/json',
        CacheControl: 'public, max-age=300',
      }),
    );
  },
};

const blockTs = async (n) => Number((await client.getBlock({ blockNumber: BigInt(n) })).timestamp);

const chain = {
  async latestBlock() {
    const b = await client.getBlock({ blockTag: 'latest' });
    return { block: Number(b.number), timestamp: Number(b.timestamp) };
  },
  async blockAtOrBefore(ts) {
    return findBlockAtOrBefore(ts, await chain.latestBlock(), blockTs);
  },
  /** One multicall; a failed sub-call comes back as null. */
  async read(calls, block) {
    const res = await client.multicall({
      allowFailure: true,
      blockNumber: BigInt(block),
      batchSize: 4096,
      contracts: calls.map((c) => ({ address: c.address, abi: ABI, functionName: c.functionName, args: c.args })),
    });
    return Object.fromEntries(calls.map((c, i) => [c.key, res[i].status === 'success' ? res[i].result : null]));
  },
};

async function fetchDefillama() {
  const res = await fetch(DEFILLAMA_URL, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseDefillama(await res.json());
}

export const handler = async (event, context) =>
  runTvl({
    store,
    chain,
    fetchDefillama,
    event,
    remainingMs: () => context.getRemainingTimeInMillis(),
  });
