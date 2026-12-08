# phusd-tvl-snapshot

A scheduled AWS Lambda that takes one Phoenix TVL reading from Ethereum mainnet once a week and
publishes the history as one static file, `s3://phusd.behodler.io/tvl.json`, served by
CloudFront at `https://phoenixdefi.app/tvl.json`. The UI's Stats tab fetches that file. There is
no API, no API key and no subgraph. It follows the same pattern as `lambda-history/`.

## What is counted

Five categories, each kept on its own line so nothing is counted twice:

| Category | What | How it is read |
|---|---|---|
| `minting` | Stables deposited through the phUSD minters (current and legacy) | Each yield strategy's vault position, less the Stable Staker's share. Includes unharvested yield. Strategies with no vault read are counted through their clients. |
| `stableStaker` | Stables staked in Stable Staker V2 (and V1 dust) | `strategy.totalBalanceOf(token, staker)` plus the stakers' idle balances |
| `staking` | phUSD staked in the phUSD farm (PhlimboV1, V2 and V3) | `phUSD.balanceOf(farm)` summed × phUSD pool price |
| `phoenixPools` | phUSD/sUSDS and Antimatter/sUSDS Uniswap V2 pools, counted in full, plus the earlier 50/50 phUSD/sUSDS pool (`phUSD_sUSDS_earlier`) while it held liquidity | 2 × sUSDS reserve × sUSDS rate. `protocolOwnedShare` = UniPoolerV2's LP share (for the earlier pool, the BalancerPoolers' share of its BPT). |
| `tokenPol` | Uniboost protocol-owned LP for EYE, SCX and Flax (vs WETH) | 2 × the dispatcher's share of the WETH reserve × ETH price, plus USDC waiting on the dispatcher |

- `totals.headline` is all five. `totals.defillamaComparable` is `minting + stableStaker`, which is
  what DefiLlama's default view counts. `totals.protocolOwned` is the protocol's LP across both
  pool categories.
- USDC, DOLA and USDe are valued at $1. **phUSD and Antimatter are never valued at $1**: both are
  priced from their pool against sUSDS (sUSDS is valued at its `convertToAssets` rate). phUSD is
  priced from whichever phUSD pool holds more sUSDS that day.
  ETH is priced from the Uniswap V2 USDC/WETH pair.
- Protocol-owned liquidity is described as "protocol-owned", not "locked": UniPoolerV2 and the
  Uniboost dispatchers have an owner-only `rescueERC20`.
- Reward reserves (phUSD waiting to be paid to stakers, the Antimatter mint allowance, NFT pots)
  are not TVL and are not counted.

### History back to launch

Every strategy, farm and pool that has ever held Phoenix value is read on every run: the current
ones, the retired yield strategies (autoDOLA and the earlier USDC, DOLA and USDe strategies), all
three Phlimbo farms and the earlier phUSD/sUSDS pool. On a live day the retired ones read zero; on
a backfilled day they hold whatever was there. That is what lets every category start in May
rather than only the deposits. Reads of retired contracts are **optional** (`isOptional` in
`lib/snapshot.mjs`): a failure counts as zero, is not listed in `partial`, and never blocks the
live snapshot.

Checked on 2026-11-30 against archive reads at the last block of each day: the
DefiLlama-comparable figure matches DefiLlama's own series within ~$250 on 20 May, 1 Jun, 30 Sep
and 15 Nov. Between 17 Jun and 23 Sep DefiLlama under-counts by ~$15k because its adapter did not
list the autoDOLA strategy; the snapshot reads it. One day reads low on purpose: at the end of
9 Jun the operator was holding the deposits in transit between strategies, so minting deposits
read $0 for that day only.

Addresses and their provenance are in `lib/config.mjs`. The Lambda cannot import the UI's
`ContractAddresses`, so they are pinned there; re-check them when phase-2-staging's
`mainnet-addresses.ts` changes (a new minter, staker, strategy or pool).

## Layout

| File | Role |
|---|---|
| `index.mjs` | Handler. Wires S3 (runtime-bundled AWS SDK v3), a viem client and the DefiLlama fetch to `runTvl`. |
| `lib/config.mjs` | Addresses, ABIs, RPC defaults, backfill floor. |
| `lib/snapshot.mjs` | The read list and the TVL maths (pure). |
| `lib/tvl.mjs` | One run: read doc → snapshot → optional backfill → DefiLlama → write. All I/O injected. |
| `test/*.test.mjs` | Vitest unit tests, no network or AWS. `test/fixture.mjs` holds real mainnet reads from 2026-11-30. Run from the repo root with `yarn test:run`. |
| `deploy.sh` | Idempotent deploy: roles, function, schedule, log retention. |

## tvl.json (schema v1)

```jsonc
{
  "version": 1,
  "chainId": 1,
  "generatedAt": "<ISO timestamp>",
  "days": [
    {
      "date": "2026-11-30", "block": 26500000, "timestamp": 1796040000,
      "prices": { "phUSD": 0.867, "antimatter": 0.987, "sUSDS": 1.118, "eth": 1651.79 },
      "categories": {
        "minting":      { "usd": 33231.72, "tokens": { "USDC": 14632.21, "DOLA": 14658.23, "USDe": 3941.28 } },
        "stableStaker": { "usd": 9468.87,  "tokens": { "USDC": 3423.11, "DOLA": 2297.0, "USDe": 3748.75 } },
        "staking":      { "usd": 14959.47, "tokens": { "phUSD": 17252.61 } },
        "phoenixPools": { "usd": 67392.82, "protocolOwnedUsd": 44784.02,
                          "pools": { "phUSD_sUSDS": { "usd", "protocolOwnedShare", "tokens" }, "Antimatter_sUSDS": { … } } },
        "tokenPol":     { "usd": 3191.69, "protocolOwnedUsd": 3191.69,
                          "pools": { "EYE": { "usd", "protocolOwnedShare", "weth" }, "SCX": { … }, "Flax": { … } } }
      },
      "totals": { "headline": 128244.57, "defillamaComparable": 42700.59, "protocolOwned": 47975.71 },
      "partial": ["…"]   // only on backfilled days where some reads failed (counted as 0)
    }
  ],
  "defillama": [ { "date": "2026-04-16", "usd": 1234.5 } ]
}
```

- One entry per UTC day, sorted by date. A second run on the same day replaces that day.
  Days are never removed.
- `defillama` is DefiLlama's own default TVL series for `phoenix-protocol`, fetched by the Lambda
  so visitors' browsers never call DefiLlama. The UI uses it for the history before our own
  snapshots start. It is kept as it was when a fetch fails.

## How a run works

1. `GetObject tvl.json`. A 404 starts an empty doc. Any other failure (403, network, bad JSON,
   wrong version or chain) aborts without writing.
2. Today's snapshot: one `multicall` (Multicall3) at the latest block. **If any read of a live
   contract fails, the snapshot is skipped** and the next run retries; a half-read day is never
   written. Optional reads (retired contracts) count as zero.
3. Optional backfill (`{"backfill": {...}}` event): one reading per UTC day at the last block of
   that day, found by binary search on block timestamps. Days before `BACKFILL_FLOOR`
   (2026-05-03) are never written: until 2 May the phUSD liquidity sat in a concentrated-liquidity
   pool whose phUSD price cannot be read as simply, so those two weeks are left to the
   `defillama` series. Contracts deployed later than a given day read as 0 and that day carries a
   `partial` list. A day whose base reads (`sUSDS.rate`, `eth.reserves`) fail is skipped: the RPC
   is not an archive node for that block. With under 30 s left the backfill stops and reports `stoppedAt`; invoke
   again to continue. Existing days are left alone unless `"overwrite": true`.
4. DefiLlama `/protocol/phoenix-protocol` is fetched and parsed to one point per day.
5. The object is written (`application/json`, `Cache-Control: public, max-age=300`) when anything
   changed.

## Configuration

Lambda environment (set by `deploy.sh`):

| Var | Default |
|---|---|
| `BUCKET` | `phusd.behodler.io` |
| `OBJECT_KEY` | `tvl.json` |
| `RPC_URLS` | `eth.drpc.org`, `mainnet.gateway.tenderly.co`, `ethereum-rpc.publicnode.com` (viem `fallback`). The first two serve archive state for free, which the backfill needs. |
| `DEFILLAMA_URL` | `https://api.llama.fi/protocol/phoenix-protocol` (optional) |

Function: `phusd-tvl-snapshot`, nodejs22.x, arm64, 256 MB, 300 s timeout, reserved concurrency 1.

## Deploy

Requires AWS CLI v2 credentials with IAM, Lambda, Scheduler and Logs access, plus `npm` and
`zip`.

```bash
cd lambda-tvl
./deploy.sh
```

Creates or updates only `phusd-tvl-*` resources: the `phusd-tvl-snapshot-role` (basic execution
plus `s3:GetObject`/`s3:PutObject` on `tvl.json` only), the `phusd-tvl-snapshot` function, the
`phusd-tvl-scheduler-role` and the `phusd-tvl-snapshot-12h` schedule (`rate(7 days)`; the name predates the weekly cadence).

## First run, backfill and checks

Lambdas are never run locally in this repo; testing means invoking the deployed function.

```bash
# today's snapshot
aws lambda invoke --function-name phusd-tvl-snapshot --region us-east-1 \
  --cli-read-timeout 360 /tmp/tvl-out.json && cat /tmp/tvl-out.json

# fill 2026-05-03 .. yesterday (about 210 days; repeat while the output has "stoppedAt")
aws lambda invoke --function-name phusd-tvl-snapshot --region us-east-1 \
  --cli-binary-format raw-in-base64-out --payload '{"backfill":{}}' \
  --cli-read-timeout 360 /tmp/tvl-out.json && cat /tmp/tvl-out.json

aws logs tail /aws/lambda/phusd-tvl-snapshot --since 15m --region us-east-1
curl -s https://phoenixdefi.app/tvl.json | jq '.days[-1].totals, (.days|length), (.defillama|length)'
```

If the backfill reports many `skipped` days, the public RPCs are not serving old state. Set
`RPC_URLS` to an archive endpoint for that one invoke (for example in the Lambda console), then
put it back.

## Cost

Once a week for a few seconds at 256 MB is inside Lambda's and EventBridge Scheduler's free
allowances. One small S3 object. Free public RPCs. No VPC, NAT or API Gateway.

## Safety

Read-only against the chain (`eth_call`, `eth_getBlockByNumber`). It never signs or sends a
transaction.

The UI deploy (`yarn deploy`) excludes `tvl.json` from its `aws s3 sync --delete`; without that
exclude every UI deploy would delete the live file.
