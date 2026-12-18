#!/usr/bin/env bash
set -euo pipefail
: "${SOURCE_REPO:?}" "${COMMIT_SHA:?}" "${TOKEN:?}"

auth=$(printf 'x-access-token:%s' "$TOKEN" | base64 -w0)
echo "::add-mask::$auth"

rm -rf src
git init -q src
if ! git -C src -c "http.extraheader=AUTHORIZATION: basic $auth" \
    fetch -q --no-tags --depth 1 "https://github.com/$SOURCE_REPO.git" "$COMMIT_SHA" >/dev/null 2>&1; then
  echo "::error::Could not fetch the source commit."
  exit 1
fi
git -C src checkout -q --detach FETCH_HEAD >/dev/null 2>&1
echo "Fetched source."
