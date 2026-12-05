#!/usr/bin/env bash
# Adapted from the Rust template's tracked-lock inventory. Audit each active
# project, including private examples, without installing or running packages.
set -euo pipefail

root=$(git rev-parse --show-toplevel)
locks=$(mktemp)
trap 'rm -f "$locks"' EXIT
git -C "$root" ls-files -z -- 'package-lock.json' '*/package-lock.json' > "$locks"

status=0
count=0
while IFS= read -r -d '' lock; do
  case "$lock" in
    dev/log/*|docs/case-studies/*/template-snapshots/*) continue ;;
  esac
  count=$((count + 1))
  directory=.
  if [[ "$lock" == */* ]]; then directory=${lock%/*}; fi
  if [[ ! -f "$root/$lock" || -L "$root/$lock" || ! -f "$root/$directory/package.json" || -L "$root/$directory/package.json" ]]; then
    printf '::error::Tracked npm project is missing a regular lock or manifest: %q\n' "$lock"
    status=1
    continue
  fi
  printf '::group::Auditing %q\n' "$lock"
  npm --prefix "$root/$directory" audit --package-lock-only --ignore-scripts --audit-level=low || status=1
  echo '::endgroup::'
done < "$locks"
if [[ "$count" == 0 ]]; then
  echo '::error::No tracked active npm lockfiles to audit'
  exit 1
fi
exit "$status"
