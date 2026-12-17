# What's new announcements

A quiet, non-modal "What's new" card (bottom-right) plus a header pill, driven by a JSON
file that is edited and uploaded by hand. No rebuild or deploy is needed to change it.

Code: `src/components/whatsNew/` (logic, provider, card, pill) and `src/hooks/useWhatsNew.ts`.

## Where the file lives

| | |
|---|---|
| Live file | `s3://phusd.behodler.io/whats-new.json`, served as `/whats-new.json` |
| Repo seed | `docs/whats-new.seed.json` (reference copy; S3 is authoritative once uploaded) |
| Dev server | `vite.config.ts` proxies `/whats-new.json` to `https://phoenixdefi.app` |
| Deploys | `scripts/deploy.sh` passes `--exclude "whats-new.json"`, so `aws s3 sync --delete` never removes the live file |

It is a sibling of `faq-data.json` and follows the same pattern
(see `docs/FAQ_DATA_EXTERNALIZATION.md`), except that nothing writes it but a human:
there is no Lambda and no admin editor.

Until the file is uploaded, the fetch 404s and the feature renders nothing. That is safe.

## Schema

A top-level JSON array of items:

```json
[
  {
    "id": "bitcoin-buildup-usdc",
    "title": "Bitcoin Buildup NFT now sells for USDC",
    "body": "You no longer need BTC to buy the Bitcoin Buildup NFT. Pay with USDC at the current mint price.",
    "cta": { "label": "Buy with USDC", "href": "/nft" },
    "publishedAt": "2026-12-01",
    "maxAgeDays": 60
  }
]
```

| Field | Type | Rules |
|---|---|---|
| `id` | string | Required, non-empty, unique and **stable**. It is the acknowledgement key: changing it re-shows the item to everyone. |
| `title` | string | Required, non-empty. |
| `body` | string | Required, non-empty. |
| `cta` | `{ label, href }` | Optional. `href` must be an in-app path (see below), otherwise the item shows with no button. |
| `publishedAt` | string | Required. ISO date `YYYY-MM-DD`, parsed as UTC. |
| `maxAgeDays` | integer | Required, positive. |

Copy rules: refer to NFTs by name (e.g. Bitcoin Buildup), never use the word "pot", and no
dollar-value stats.

### Validation

Malformed items (missing or empty `id`/`title`/`body`, unparseable or impossible date,
non-integer or non-positive `maxAgeDays`) are dropped. A later item whose `id` repeats an
earlier one is dropped. A fetch failure, a non-OK status, a non-JSON body or a non-array body
renders nothing. Nothing ever throws.

### CTAs are navigation only

A CTA acknowledges its item and then navigates in-app with `useNavigate()`. It never connects
a wallet, opens a wallet modal, requests a signature or prepares a transaction.

`href` is accepted only if it starts with `/`, does not start with `//`, and contains no `:`,
no backslash and no whitespace. So `/nft` and `/staking` work, while `https://…`, `//host`,
`javascript:…` and `""` are rejected. Valid routes are those in `src/lib/tabRoutes.ts`
(`/`, `/staking`, `/nft`, `/forge`, `/stats`); anything else falls through the router's
catch-all to `/`.

## Visibility rules

An item is shown only if all of these hold:

- its `id` has not been acknowledged in this browser;
- `publishedAt` parses as a date and is not in the future (so you can schedule an item);
- `floor((now - publishedAt) / 1 day) <= maxAgeDays`.

The card is also held back, rendering nothing (no card, no pill), while:

- the legal disclaimer has not been acknowledged (a first-time visitor sees the disclaimer
  first, then the card);
- maintenance mode (`src/config/maintenance.ts`) is on;
- the file is still loading.

## Interactions and storage keys

| Action | Effect |
|---|---|
| **Got it** | Acknowledges that item permanently. |
| **CTA button** | Acknowledges that item, then navigates to `cta.href`. |
| **Dismiss all** | Acknowledges every visible item. |
| **X** / **Remind me later** | Hides the card for this visit only. The header pill appears. |
| **Header pill** | Shown only when items are visible and the card is closed. Reopens the card and clears the snooze. |

| Key | Storage | Value |
|---|---|---|
| `phoenix-whats-new-acked` | `localStorage` | JSON array of acknowledged ids. Never pruned: an id that leaves the JSON stays harmlessly, so re-publishing it does not re-show it. Corrupt data reads as `[]`. |
| `phoenix-whats-new-snoozed` | `sessionStorage` | `'1'` while snoozed. A "visit" is a browser session: reloading keeps the card snoozed, a new tab or session shows it again. |
| `phlimbo-disclaimer-acknowledged` | `localStorage` | Read only (owned by `DisclaimerModal`). |

## Publishing an update (human, by hand)

1. Edit `docs/whats-new.seed.json`. Add new items with a fresh `id`; do not reuse or rename ids.
2. Publish it:
   ```
   yarn whats-new:publish
   ```
   `scripts/publishWhatsNew.sh` first runs the "seed file" guard test, so a file with a dropped
   item, a lost CTA or banned copy is never uploaded. It then copies the file alone to
   `s3://phusd.behodler.io/whats-new.json` as the `phoenix-deploy` profile, invalidates only
   `/whats-new.json` on CloudFront and waits for the invalidation to finish.
3. Check `https://phoenixdefi.app/whats-new.json` returns the new JSON.
4. Commit the seed, so the repo copy matches what is live.

To withdraw an item early, delete it from the file (or lower its `maxAgeDays`) and re-publish.
