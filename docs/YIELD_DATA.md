# `yield.json` — S3-only weekly gross yield

`yield.json` follows the same pattern as `history.json` and `tvl.json` (see
[HISTORY_DATA.md](./HISTORY_DATA.md), [TVL_DATA.md](./TVL_DATA.md)): a JSON object that lives
**only** in the S3 bucket, never in `public/` or the build output, and that the UI fetches at a
root-relative path.

| | |
|---|---|
| Object | `s3://phusd.behodler.io/yield.json` |
| URL | `https://phoenixdefi.app/yield.json` (fetch as `/yield.json`) |
| Writer | the `phusd-yield-indexer` Lambda, once a week (`lambda-yield/`, schedule `phusd-yield-weekly`, `rate(7 days)`) |
| Cache | `Cache-Control: public, max-age=300`; no CloudFront invalidation |
| Contents | the **gross** yield of the three yield strategies registered on the mainnet StableYieldAccumulator (USDC/autoUSD, USDe/sUSDe, DOLA/sDOLA), as a gap-free weekly series per strategy, from each strategy's deploy block |
| Reader | the **Stats** tab's stacked "Yield" chart (story 111) |

How it is measured is in [`lambda-yield/README.md`](../lambda-yield/README.md). In short:

- **Gross** means the `SurplusSkimmed.amount` each strategy reports when it is skimmed — before
  the set-aside buffer, swap slippage, the SYA discount or the nudge/Phlimbo split. The SYA's own
  `RewardsCollected` is net and is not used.
- Every skim on these strategies counts, whoever performed it (old SYAs, the current SYA, the
  owner during the Saga-2 migration).
- Each run also snapshots the pending yield, `SYA.getYield(strategy)`, at the finalized block.
- Each interval's accrual is spread linearly by time over the Monday-00:00-UTC weeks it overlaps.
  The last week (the one containing the latest snapshot) is partial and marked `provisional`.
- All three tokens are valued at $1 per unit. Negative weeks (a vault share-price drop) are
  clamped to 0 in `usd`; the unclamped value is kept in `rawUsd`.

## Wiring that keeps it alive

- **Deploy exclude.** `scripts/deploy.sh` (run by `yarn deploy`) passes `--exclude "yield.json"`
  to the second `aws s3 sync … --delete`. Without it, every UI deploy deletes the live file. The
  Lambda can rebuild it from the chain, but only with a full backfill run (or several).
- **Dev proxy.** `vite.config.ts` proxies `/yield.json` to `https://phoenixdefi.app`.
- **CloudFront.** `cloudfront/spa-router.js` only rewrites dot-less paths, so `/yield.json`
  passes through to S3 unchanged.
- **RPC key.** The Lambda's primary RPC URL is the SSM SecureString
  `/phoenix/phusd-yield/rpc-url`, created by hand. It is never in the environment, the logs or the
  file. Without it the Lambda runs on public fallback RPCs (slower backfill, still correct).

## Before the Lambda is deployed

`/yield.json` does not exist until the Lambda has run. The Stats tab's Yield chart must treat a
404 as "not available yet". Deploy the Lambda (`lambda-yield/deploy.sh`, see the runbook in its
README), invoke it until every cursor is at head and a snapshot is taken, then deploy the UI.
