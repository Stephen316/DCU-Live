#!/usr/bin/env bash
# The checks CI runs, runnable locally so a push is never the first time they run.
# .github/workflows/web.yml and mobile.yml use the same npm commands, so a green run here means
# the same commands pass there.
#
#   scripts/ci.sh          # web, then mobile
#   scripts/ci.sh web      # the console: lint, then a production build (type-checks every file)
#   scripts/ci.sh mobile   # the Expo app: type-check, lint, unit tests, a bundle budget and Chrome smoke tests
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"

web() {
  cd "$root/web"
  [ -d node_modules ] || npm ci
  # next build and next dev share web/.next; building under a running dev server leaves
  # it serving a half-replaced tree.
  if [ -z "${CI:-}" ] && lsof -iTCP:3100 -sTCP:LISTEN >/dev/null 2>&1; then
    echo "web: stop the dev server on :3100 first — it shares web/.next with next build" >&2
    return 1
  fi
  npm run lint
  npm run build
}

mobile() {
  cd "$root/mobile"
  [ -d node_modules ] || npm ci
  npm run ci:check
  npm run ci:bundle
  npm run ci:browser
}

case "${1:-all}" in
  web) web ;;
  mobile) mobile ;;
  all) web; mobile ;;
  *) echo "usage: scripts/ci.sh [web|mobile|all]" >&2; exit 2 ;;
esac
