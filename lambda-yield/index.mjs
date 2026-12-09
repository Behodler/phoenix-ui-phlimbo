// phusd-yield-indexer — scheduled (weekly) Lambda.
//
// Indexes the GROSS yield of the three yield strategies registered on the
// mainnet StableYieldAccumulator: every SurplusSkimmed event since each
// strategy's deploy block, plus a SYA.getYield snapshot per run, spread into a
// weekly per-strategy series in s3://$BUCKET/$OBJECT_KEY (yield.json, schema v1).
// Read-only against the chain: eth_getLogs, eth_getBlockByNumber, eth_call.
//
// The primary RPC URL is read from an SSM SecureString ($RPC_URL_PARAM) at cold
// start and cached. It embeds an API key: it is never logged, thrown or
// stored — logs show its hostname only, and every log line and rethrown error
// is sanitised. See README.md.
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { createPublicClient, fallback, http } from 'viem';
import { mainnet } from 'viem/chains';
import { makeChain } from './lib/chain.mjs';
import { DEFAULT_RPC_URL_PARAM } from './lib/config.mjs';
import { runIndexer, stringifyDoc } from './lib/indexer.mjs';
import { makeSafeLog, makeSanitizer, parseFallbacks, resolveRpcUrls, sanitizeError } from './lib/rpc.mjs';

const BUCKET = process.env.BUCKET ?? 'phusd.behodler.io';
const OBJECT_KEY = process.env.OBJECT_KEY ?? 'yield.json';
const RPC_URL_PARAM = process.env.RPC_URL_PARAM ?? DEFAULT_RPC_URL_PARAM;
const FALLBACKS = parseFallbacks(process.env.RPC_URLS);

const s3 = new S3Client({});
const ssm = new SSMClient({});

// Module-level cache (warm invocations reuse it), like the FAQ lambda's
// cachedPassword. Only a successful SSM read is cached: a failure falls back to
// the public RPCs for this invocation and is retried on the next one.
let cachedRpc = null;

async function getRpc(log) {
  if (cachedRpc) return cachedRpc;
  const resolved = await resolveRpcUrls({
    paramName: RPC_URL_PARAM,
    fallbacks: FALLBACKS,
    log,
    getParameter: async (Name) => {
      const out = await ssm.send(new GetParameterCommand({ Name, WithDecryption: true }));
      return out.Parameter?.Value;
    },
  });
  const sanitize = makeSanitizer(resolved.secret ? [resolved.secret] : []);
  const client = createPublicClient({
    chain: mainnet,
    batch: { multicall: false },
    transport: fallback(
      resolved.urls.map((url) => http(url, { timeout: 20_000, retryCount: 1, retryDelay: 500 })),
      { retryCount: 0 },
    ),
  });
  const rpc = { client, sanitize };
  if (resolved.secret) cachedRpc = rpc;
  return rpc;
}

const store = {
  async read() {
    try {
      const out = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: OBJECT_KEY }));
      return JSON.parse(await out.Body.transformToString()); // a parse error throws → nothing written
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
        Body: stringifyDoc(doc),
        ContentType: 'application/json',
        CacheControl: 'public, max-age=300',
      }),
    );
  },
};

export const handler = async (_event, context) => {
  // Before the SSM read there is no secret to redact; resolveRpcUrls logs hostnames only.
  const { client, sanitize } = await getRpc(console.log);
  const log = makeSafeLog(console.log, sanitize);
  try {
    const { summary } = await runIndexer({
      store,
      chain: makeChain(client),
      remainingMs: () => context.getRemainingTimeInMillis(),
      log,
    });
    return summary;
  } catch (err) {
    // Rethrow a plain, sanitised Error: viem errors carry the request URL in
    // message, details and metaMessages, which the runtime would serialise.
    const safe = sanitizeError(err, sanitize);
    log(`ERROR ${safe.message}`);
    throw safe;
  }
};
