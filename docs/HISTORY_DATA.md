# `history.json` — S3-only activity history

`history.json` follows the same pattern as `faq-data.json` (see
[FAQ_DATA_EXTERNALIZATION.md](./FAQ_DATA_EXTERNALIZATION.md)): a JSON object that
lives **only** in the S3 bucket, never in `public/` or the build output, and that the UI
fetches at a root-relative path.

| | |
|---|---|
| Object | `s3://phusd.behodler.io/history.json` |
| URL | `https://phoenixdefi.app/history.json` (fetch as `/history.json`) |
| Writer | the `phusd-history-indexer` Lambda, every 12 h (`lambda-history/`) |
| Cache | `Cache-Control: public, max-age=300`; no CloudFront invalidation |
| Contents | NFT Bonfire burns, Antimatter annihilations (Forge + Stake + Boost), batch mints of the live (step-lock) lockable minter |

The schema (v1) and the indexer's behaviour are documented in
[`lambda-history/README.md`](../lambda-history/README.md).

## Frozen batch-mint history (committed, not in S3)

The retired NudgeDiscountBatchMinter (`0xD412…C42a`) stopped at the 2026-12-04 step-lock
cutover. Its 34 `BatchMinted` rows (blocks 26448947 → 26552650) are committed verbatim at
`src/data/history/nudgeDiscountMinterBatchMints.mainnet.json` (same shape as `BatchMintRow`).
(`src/data/history/retiredBatchMints.ts` exports them; the Stats tab's Activity card counts them too.)
`RecentBatchMints` shows frozen ∪ live rows, deduped on `txHash.toLowerCase():logIndex`, newest
first. If the live fetch fails, the section still says "History unavailable right now"; frozen-only
data is not shown on its own, because it would look current.

The Lambda no longer scans that minter, and on its first run after the redeploy it migrates the
live file. It drops those rows and swaps the `batchMint` cursor for `batchMintLockable`. Retiring a
future minter follows the same order: **freeze rows → repoint → migrate**. The UI file must be
captured before the Lambda redeploy, and the UI build deployed soon after it. See *Retiring a batch
minter* in the Lambda README.

## Wiring that keeps it alive

- **Deploy exclude.** The root `package.json` `deploy` script passes
  `--exclude "history.json"` to the second `aws s3 sync … --delete`. Without it, every UI
  deploy deletes the live file, and the history is empty until the Lambda's next run rebuilds
  it from scratch.
- **Dev proxy.** `vite.config.ts` proxies `/history.json` to `https://phoenixdefi.app`, as
  it does for `/faq-data.json`. Otherwise the dev server answers with its SPA `index.html`
  fallback, and the JSON parse fails.
- **CloudFront.** `cloudfront/spa-router.js` only rewrites dot-less paths, so
  `/history.json` passes through to S3 unchanged.
