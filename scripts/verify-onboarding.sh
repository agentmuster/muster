#!/usr/bin/env bash
# Post-build checks only. Vite empties the renderer directory during a build.
# Running a build alongside Electron can remove chunks the test hasn't loaded yet.
set -euo pipefail
cd "$(dirname "$0")/.."
runtime="${1:-.data/release-runtime}"
runtime="$(cd "$runtime" && pwd)"
export PATH="$runtime/python/bin:$PATH"
export MUSTER_TEST_PYTHON="$runtime/python/bin/python3"
for file in dist/index.html desktop/renderer/workspace.js desktop/managed/service.tgz desktop/managed/release.json \
  "$runtime/python/bin/python3" "$runtime/tools/node_modules/.bin/pi"; do
  if [[ ! -f "$file" ]]; then
    printf 'Missing build artifact %s. Complete the managed Mac build first.\n' "$file" >&2
    exit 1
  fi
done
mkdir -p .data
logs="$(mktemp -d "$PWD/.data/onboarding-checks-XXXXXXXX")"
printf 'Saving checks under %s\n' "$logs"
check() {
  local name="$1" started="$SECONDS"
  shift
  printf '%s  Starting %s\n' "$(date '+%T')" "$name"
  if "$@" >"$logs/$name.log" 2>&1; then
    printf '%s  Passed %s in %ss\n' "$(date '+%T')" "$name" "$((SECONDS-started))"
  else
    printf '%s  Failed %s. See %s/%s.log\n' "$(date '+%T')" "$name" "$logs" "$name" >&2
    tail -n 35 "$logs/$name.log" >&2
    exit 1
  fi
}
# Deliberately sequential. No retries or live account, session or provider calls.
check types npm run typecheck
check desktop-types ./node_modules/.bin/tsc --noEmit -p desktop/tsconfig.json
check unit npm test
check onboarding npm run smoke:onboarding -- "$runtime" --desktop
check work-apps node scripts/smoke-work-apps.mjs
check queue npm run smoke:queue
check actions npm run smoke:actions
check install npm run smoke:install
check stopped-migration npm run smoke:install -- --migrate
check live-migration npm run smoke:install -- --migrate --live-legacy
printf 'All post-build checks passed.\n'
