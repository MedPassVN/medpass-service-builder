#!/usr/bin/env bash
set -uo pipefail
: "${LOG_DIR:?}"
mkdir -p "$LOG_DIR"
cd src

quiet() {
  env -u GITHUB_STEP_SUMMARY -u GITHUB_OUTPUT -u GITHUB_ENV -u GITHUB_PATH -u GITHUB_STATE \
    -u GITHUB_ACTIONS -u ACTIONS_RUNTIME_TOKEN -u ACTIONS_ID_TOKEN_REQUEST_TOKEN \
    NEXT_TELEMETRY_DISABLED=1 NO_COLOR=1 FORCE_COLOR=0 "$@"
}

check() {
  local name=$1; shift
  ( quiet "$@" >"$LOG_DIR/$name.log" 2>&1; echo $? >"$LOG_DIR/$name.exit" ) &
}

printf '%s\n' install >"$LOG_DIR/checks.txt"

check install npm ci --no-audit --no-fund
wait
if [ "$(cat "$LOG_DIR/install.exit")" != 0 ]; then
  echo "✗ install"
  exit 1
fi
echo "✓ install"

printf '%s\n' typecheck lint test test-dst test-deploy build >>"$LOG_DIR/checks.txt"

check typecheck npx tsc --noEmit -p .
check lint npm run lint
check test-deploy npm run test:deploy
check test npm test
wait
check test-dst env TZ=America/New_York npm test -- __tests__/lib/services/iap-grant-service.test.ts
check build npm run build
wait

failed=0
while IFS= read -r name; do
  if [ "$(cat "$LOG_DIR/$name.exit" 2>/dev/null || echo 1)" = 0 ]; then
    echo "✓ $name"
  else
    echo "✗ $name"
    failed=1
  fi
done < <(tail -n +2 "$LOG_DIR/checks.txt")
exit "$failed"
