#!/bin/bash
# Prefer any Node 18+ so the game still starts when the default node is older.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

choose() {
  local candidate major
  for candidate in "$@"; do
    if [ -z "$candidate" ] || [ ! -x "$candidate" ]; then
      continue
    fi
    major="$("$candidate" -p 'Number(process.versions.node.split(".")[0])')"
    if [ "$major" -ge 18 ]; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

SYSTEM_NODE="$(command -v node || true)"
NODE="$(choose \
  "$ROOT/.tools/node/bin/node" \
  "/Applications/Cursor.app/Contents/Resources/app/resources/helpers/node" \
  "/opt/homebrew/bin/node" \
  "/usr/local/bin/node" \
  "$SYSTEM_NODE")" || {
  echo "Gift Guess needs Node.js 18 or newer. Current node: ${SYSTEM_NODE:-missing}." >&2
  exit 1
}

export PATH="$(dirname "$NODE"):$PATH"
cd "$ROOT"

case "${1:-dev}" in
  test)
    exec "$NODE" --test server/game.test.js server/seed.test.js server/flow.test.js
    ;;
  build)
    exec "$NODE" ./node_modules/vite/bin/vite.js build
    ;;
  dev)
    exec "$NODE" ./node_modules/concurrently/dist/bin/concurrently.js \
      -n server,web -c green,yellow \
      "$NODE server/index.js" \
      "$NODE ./node_modules/vite/bin/vite.js --host 0.0.0.0"
    ;;
  *)
    echo "Use dev, test, or build." >&2
    exit 1
    ;;
esac
