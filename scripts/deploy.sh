#!/usr/bin/env bash
# Build and deploy the UI to S3 + CloudFront.
#
# Runs as the scoped `phoenix-deploy` AWS profile (IAM user phoenix-ui-deployer:
# write to s3://phusd.behodler.io and invalidate E1R43V3HMD4UVM, nothing else).
# Refuses to deploy a working tree with uncommitted changes, so what ships is
# always a commit, and tags that commit so the live build can be traced.
set -euo pipefail

export AWS_PROFILE="${AWS_PROFILE:-phoenix-deploy}"
BUCKET=phusd.behodler.io

if [ -n "$(git status --porcelain)" ]; then
  echo "Refusing to deploy: the working tree has uncommitted changes." >&2
  git status --short >&2
  exit 1
fi

COMMIT=$(git rev-parse --short HEAD)
echo "Deploying $COMMIT as $(aws sts get-caller-identity --query Arn --output text)"

yarn build

aws s3 sync dist/build/assets "s3://$BUCKET/assets" --delete \
  --cache-control "public,max-age=31536000,immutable"

# faq-data.json, history.json, tvl.json and yield.json are written by Lambdas,
# and whats-new.json is uploaded by hand (docs/WHATS_NEW.md); none of them come
# from the build, so excluding them keeps --delete from wiping the live files.
aws s3 sync dist/build "s3://$BUCKET" --delete \
  --exclude "faq-data.json" --exclude "history.json" --exclude "tvl.json" \
  --exclude "yield.json" --exclude "whats-new.json" \
  --exclude "assets/*" --cache-control "no-cache"

bash scripts/invalidateCDN.sh

TAG="deploy-$(date -u +%Y%m%d-%H%M%S)"
git tag "$TAG" HEAD
echo "Deployed $COMMIT, tagged $TAG (local tag; push with: git push origin $TAG)"
