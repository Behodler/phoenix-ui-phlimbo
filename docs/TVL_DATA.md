# `tvl.json` — S3-only TVL history

`tvl.json` follows the same pattern as `history.json` (see [HISTORY_DATA.md](./HISTORY_DATA.md)):
a JSON object that lives **only** in the S3 bucket, never in `public/` or the build output, and
that the UI fetches at a root-relative path.

| | |
|---|---|
| Object | `s3://phusd.behodler.io/tvl.json` |
| URL | `https://phoenixdefi.app/tvl.json` (fetch as `/tvl.json`) |
| Writer | the `phusd-tvl-snapshot` Lambda, once a week (`lambda-tvl/`) |
| Cache | `Cache-Control: public, max-age=300`; no CloudFront invalidation |
| Contents | one TVL snapshot per UTC day, by category, plus DefiLlama's own series |
| Reader | the **Stats** tab (`/stats`, `src/components/vault/stats/`) via `src/hooks/useTvl.ts` |

What is counted, and why, is in [`lambda-tvl/README.md`](../lambda-tvl/README.md). In short:
the headline is minting deposits + Stable Staker + staked phUSD + the liquidity pools (in
full) + the Uniboost protocol token LP (EYE, SCX, Flax), each on its own line. The DefiLlama-comparable figure is
minting deposits + Stable Staker. phUSD and Antimatter are priced from their pools, never at $1.
The backfill reads retired strategies, farms and the earlier phUSD pool too, so every category
has history from 2026-05-03.

## Wiring that keeps it alive

- **Deploy exclude.** `scripts/deploy.sh` (run by `yarn deploy`) passes `--exclude "tvl.json"` to
  the second `aws s3 sync … --delete`. Without it, every UI deploy deletes the live file and the
  history is lost (the Lambda only re-creates today's day, plus whatever a backfill restores).
- **Dev proxy.** `vite.config.ts` proxies `/tvl.json` to `https://phoenixdefi.app`.
- **CloudFront.** `cloudfront/spa-router.js` only rewrites dot-less paths, so `/tvl.json`
  passes through to S3 unchanged.
- **No third-party calls from the browser.** DefiLlama's series is fetched by the Lambda and
  embedded in `tvl.json`, so the Stats tab only ever requests `/tvl.json` from our own origin.

## Before the Lambda is deployed

The Stats tab renders "TVL figures are not available right now" until `tvl.json` exists. Deploy
the Lambda (`lambda-tvl/deploy.sh`), invoke it once, run the backfill, then deploy the UI.
