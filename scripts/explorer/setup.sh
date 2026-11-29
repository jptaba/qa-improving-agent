#!/usr/bin/env bash
# Prepare a nightly exploration: install deps, start the demo app, wait for health.
# Usage: bash scripts/explorer/setup.sh   (prints the app pid; stop it with `kill <pid>`)
set -euo pipefail
cd "$(dirname "$0")/../.."
BASE="${BASE_URL:-http://localhost:4173}"
npm ci --silent
# Browser install can fail in sandboxes; the MCP browser or a preinstalled Chromium may still work.
npx playwright install --with-deps chromium || echo "warn: playwright install failed; continuing" >&2
if ! curl -fs "$BASE/api/health" >/dev/null 2>&1; then
  nohup node demo-aut/server.mjs >/tmp/aut.log 2>&1 &
  echo "started app pid $!"
fi
for _ in $(seq 1 30); do
  curl -fs "$BASE/api/health" && { echo; echo "ready: $BASE"; exit 0; }
  sleep 1
done
echo "app did not become healthy; see /tmp/aut.log" >&2
exit 1
