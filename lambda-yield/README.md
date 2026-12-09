# phusd-yield-indexer

A scheduled AWS Lambda that measures the **gross** yield produced by the three yield strategies
registered on the mainnet StableYieldAccumulator (SYA `0x9d69c68F354575B95c1ebf7E87DB85BF3BFF2cE8`)
and publishes it once a week as one static file, `s3://phusd.behodler.io/yield.json`, served by
CloudFront at `https://phoenixdefi.app/yield.json`. It feeds the Stats tab's stacked "Yield"
chart. There is no API and no subgraph. It follows the same pattern as `lambda-history/` and
`lambda-tvl/`; see also [`docs/YIELD_DATA.md`](../docs/YIELD_DATA.md).

| key | strategy | type | token | vault | deploy block |
|---|---|---|---|---|---|
| `USDC` | `0xaFDf8DeA96a0F37Aae4869f813901bf73a3eAB83` | ERC4626YieldStrategy | USDC (6) | autoUSD | 25327169 |
| `USDe` | `0xaC2e5936Eca286eC364d4D5Bcca33145fBe57f95` | ERC4626MarketYieldStrategy | USDe (18) | sUSDe | 25283693 |
| `DOLA` | `0x981c7BE1460c7C8Cb40B8EB5908B29510Ae0B7EE` | ERC4626YieldStrategy | DOLA (18) | sDOLA | 26042922 |

Addresses and deploy blocks, with their broadcast-receipt provenance, are pinned in
`lib/config.mjs`. Each run compares them with the SYA's live `getYieldStrategies()` and logs a
warning on any difference; it never changes behaviour on its own.

## Method

**Gross = `SurplusSkimmed`.** Every strategy emits
`SurplusSkimmed(token, client, withdrawer, amount, recipient)` once per surplus-bearing client
each time it is skimmed. `amount` is that client's share of the position value minus its
principal, in the token's native decimals: the gross snapshot, before the set-aside buffer, swap
slippage, the SYA discount or the nudge/Phlimbo split. The SYA's `RewardsCollected` is net of
buffer and slippage and is not used. Logs are read from the strategy contracts, not the SYA, so
claims made through the old SYAs (`0x3C69…`, `0x0cD3…`) are included. **There is no withdrawer
filter**: every skim on these strategies is realised yield, including two USDe skims by the owner
EOA during the Saga-2 migration.

**Snapshots.** Once every strategy's cursor has reached the finalized block, the run reads
`SYA.getYield(strategy)` for each strategy **at that same block** (so the logs and the reads
share one state) and appends `{ block, timestamp, yields }`. `getYield` is the sum over
authorised clients of `max(0, balance − principal)`, so at identical state it equals what a skim
would emit. If a cursor is short of the head (a backfill that ran out of time), no snapshot is
taken; the next run catches up.

**Observation points** per strategy: its deploy (pending 0); each skim transaction (the
`SurplusSkimmed` amounts of that tx summed over clients; pending after it is 0); each snapshot
(pending = `yields[key]`). For consecutive points a → b:

```
accrued(a, b] = pendingBefore(b) − pendingAfter(a)
```

Before tracking starts this is just "the skim at b, spread back to the previous skim (or the
deploy)". Once snapshots exist it gives exact snapshot-to-snapshot accrual, with any skim in
between accounted for. The same rule covers both.

**Weeks.** Each interval's accrual is spread **linearly by time** over the UTC ISO weeks
(Monday 00:00 UTC; `week` is that Monday as `YYYY-MM-DD`) it overlaps, in BigInt integer seconds
(`accrued × overlap / interval`, the last week taking the remainder so the parts sum exactly),
then converted to USD at $1 per token unit (the SYA's own `TokenConfigSet` rate is 1e18 for all
three, and lambda-tvl values them the same way). The series runs gap-free from the earliest
deploy week to the week containing the latest observation — normally the latest snapshot — which
is the current, partial week and is marked `provisional: true`. Nothing after it is emitted. A
strategy that did not exist yet in a week contributes 0.

**Negative weeks.** A vault share-price drop can make an interval negative (`getYield` floors at
0 per client). Negative values are kept internally; each strategy's weekly `usd` is clamped at 0
and the unclamped value is kept in `rawUsd`. `total` is the sum of the clamped values.

**Granularity.** Before the tracker's first snapshot, the weekly shape is a linear spread between
claims: exact in total, smoothed within long claim gaps. After it, accrual is exact per snapshot
interval (weekly) and spread linearly only within each interval.

**Retired strategies.** If `getYield` reverts `StrategyNotRegistered`, the strategy is marked
`retiredAt: { block, timestamp }`, is no longer snapshotted and keeps its history; the run logs a
warning and does not fail. Freezing and checkpointing a retired strategy's series (S3/DynamoDB) is
future work.

## Layout

| File | Role |
|---|---|
| `index.mjs` | Handler. Reads the SSM RPC URL (cached per container), wires S3 (runtime-bundled AWS SDK v3) and a viem client to `runIndexer`, sanitises every log line and any rethrown error. |
| `lib/config.mjs` | Strategies, SYA, deploy blocks (with provenance), event/ABIs, fallback RPCs, scan settings, schema version. |
| `lib/rpc.mjs` | RPC list resolution (SSM first, then fallbacks), hostname-only logging, secret sanitiser. |
| `lib/chain.mjs` | viem chain adapter (getLogs, block timestamps, `getYield` with `StrategyNotRegistered` → `null`). Shared with the dry-run script. |
| `lib/scan.mjs` | Adaptive chunked block-range scanner (a copy of `lambda-history/lib/scan.mjs`; each zip is self-contained). |
| `lib/indexer.mjs` | One run: read/validate → scan → snapshot → weeks → guarded write. All I/O injected. |
| `lib/weekly.mjs` | Pure weekly maths: observation points, interval accrual, BigInt spreading, clamping. |
| `scripts/dry-run.mjs` | Local read-only run against mainnet with an in-memory store. Not in the zip. |
| `test/*.test.mjs` | Vitest unit tests, no network or AWS. Run from the repo root with `yarn test:run`. |
| `deploy.sh` | Idempotent deploy: roles, function, schedule, log retention. |

Scan settings: `initialChunk 50 000`, `minChunk 100` (lower than lambda-history's 500 so drpc's
100-block free-plan cap still makes progress), `maxChunk 200 000`, stop when < 30 s remain.

## yield.json (schema v1)

```jsonc
{
  "version": 1,
  "chainId": 1,
  "generatedAt": "<ISO timestamp>",
  "sya": "0x9d69c68F354575B95c1ebf7E87DB85BF3BFF2cE8",
  "strategies": [
    { "key": "USDC", "address": "0xaFDf…", "token": "USDC", "decimals": 6, "label": "USDC (autoUSD)",
      "deployBlock": 25327169, "deployTimestamp": 1781578319, "retiredAt": null }
    // … USDe, DOLA. retiredAt becomes { "block": n, "timestamp": s } once unregistered.
  ],
  "cursors": { "USDC": 26588959, "USDe": 26588959, "DOLA": 26588959 },   // last fully scanned block
  "skims": [
    { "strategy": "USDC", "txHash": "0x…", "logIndex": 3, "blockNumber": 25400000, "timestamp": 1782000000,
      "client": "0x…", "withdrawer": "0x…", "amount": "4000000" }            // native decimals, decimal string
  ],
  "snapshots": [
    { "block": 26588959, "timestamp": 1796774999, "yields": { "USDC": "21240479", "USDe": "…", "DOLA": "…" } }
  ],
  "weeks": [
    { "week": "2026-11-30", "usd": { "USDC": 21.24, "USDe": 9.95, "DOLA": 18.13 },
      "rawUsd": { "USDC": 21.24, "USDe": 9.95, "DOLA": 18.13 }, "total": 49.33 },
    { "week": "2026-12-07", "usd": { … }, "rawUsd": { … }, "total": 14.54, "provisional": true }
  ]
}
```

- Amounts are BigInt decimal strings; USD values are numbers rounded to 6 decimal places.
- `weeks` is derived: recomputed in full on every run from `skims` + `snapshots`.
- Rows are deduplicated on `txHash:logIndex` and sorted by `(blockNumber, logIndex)`. A cursor
  advances only after its rows' timestamps were fetched.
- **Guarded write.** The stored doc is validated (`assertValidDoc`: version, chain, arrays,
  cursors); a read error other than 404 aborts the run without writing. The run refuses (throws)
  if `skims` or `snapshots` would shrink, and writes only when there are new skims, cursor
  movement, a new snapshot, a strategy metadata change (e.g. a retirement) or no existing doc.

## RPC and the SSM key

- `RPC_URL_PARAM` (default `/phoenix/phusd-yield/rpc-url`) names an SSM **SecureString** holding
  the human's own RPC URL. It is read with `GetParameter(WithDecryption)` at cold start and cached
  for warm invocations (only a successful read is cached).
- RPC order: `[ssmUrl, tenderly, drpc, publicnode]`. tenderly is the only public RPC that
  answered a large historical getLogs; drpc caps getLogs at 100 blocks on its free plan;
  publicnode refuses archive getLogs. `RPC_URLS` (comma list) overrides the **fallbacks** only.
- If the parameter is missing or unreadable, the run logs a WARNING and continues on the
  fallbacks only. The first backfill may then take several invocations; cursors persist.
- **The URL contains an API key and is never logged, thrown or stored.** Logs show only its
  hostname. viem's `HttpRequestError` messages include the request URL, so every log line and
  any rethrown error is passed through a sanitiser that replaces the URL with `<primary-rpc>`
  (unit-tested in `test/rpc.test.mjs`). `deploy.sh` puts only the parameter **name** in the
  environment.

Transport: `http(url, { timeout: 20 000, retryCount: 1, retryDelay: 500 })` inside
`fallback(…, { retryCount: 0 })`, as in the other Lambdas.

## Testing

```bash
yarn test:run lambda-yield            # unit tests, from the repo root
node lambda-yield/scripts/dry-run.mjs # read-only mainnet run, in-memory store; RPC_URL=… optional
cd lambda-yield && npm run build      # produces function.zip
```

The Lambda itself can only be tested by invoking the deployed function (see below).

## Deploy runbook (the human runs this)

1. **Create a dedicated RPC API key** in your provider's dashboard for this Lambda. Do not reuse
   the deploy key. Restrict it to read methods (`eth_getLogs`, `eth_call`, `eth_blockNumber`,
   `eth_getBlockByNumber`, `eth_chainId`) and set a monthly cap if the provider supports one.
2. **Store it** without echoing it into shell history:
   ```bash
   export AWS_PROFILE=phoenix-admin   # MFA prompt
   read -rs RPC && aws ssm put-parameter --name /phoenix/phusd-yield/rpc-url \
     --type SecureString --value "$RPC" --overwrite >/dev/null; unset RPC
   ```
3. **Deploy:** `cd lambda-yield && AWS_PROFILE=phoenix-admin ./deploy.sh`
   (function `phusd-yield-indexer`, role `phusd-yield-indexer-role` with inline policy
   `phusd-yield-access`, scheduler role `phusd-yield-scheduler-role`, schedule
   `phusd-yield-weekly` at `rate(7 days)`, no retries, reserved concurrency 1, 14-day logs).
4. **Backfill and verify (remote invocation):**
   ```bash
   aws lambda invoke --function-name phusd-yield-indexer --log-type Tail /tmp/yield-out.json \
     --query LogResult --output text | base64 -d
   ```
   Repeat until the logs show every cursor at head and a snapshot taken. Check that the logs show
   the primary RPC **hostname only**, with no key.
5. **Check the published file:**
   ```bash
   curl -s https://phoenixdefi.app/yield.json | jq '.weeks[-3:], (.skims|length), (.snapshots|length)'
   ```
6. The schedule then runs weekly with no further action.
