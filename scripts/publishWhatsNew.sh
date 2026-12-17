#!/usr/bin/env bash
# Publish docs/whats-new.seed.json as the live /whats-new.json (see docs/WHATS_NEW.md).
#
# Uploads that single file and invalidates only its CloudFront path. It never
# syncs a folder, so nothing else in the bucket is touched. Runs as the scoped
# `phoenix-deploy` AWS profile, the same one `yarn deploy` uses.
set -euo pipefail

export AWS_PROFILE="${AWS_PROFILE:-phoenix-deploy}"
BUCKET=phusd.behodler.io
DIST_ID=E1R43V3HMD4UVM
SEED=docs/whats-new.seed.json

cd "$(dirname "$0")/.."

# Refuse to upload a file the card would reject or partly drop.
npx vitest run src/components/whatsNew/WhatsNew.test.tsx -t 'seed file'

aws s3 cp "$SEED" "s3://$BUCKET/whats-new.json" --content-type application/json

ID=$(aws cloudfront create-invalidation --distribution-id "$DIST_ID" --paths '/whats-new.json' --query 'Invalidation.Id' --output text)
aws cloudfront wait invalidation-completed --distribution-id "$DIST_ID" --id "$ID"
echo "Published whats-new.json (invalidation $ID). Check https://phoenixdefi.app/whats-new.json"
