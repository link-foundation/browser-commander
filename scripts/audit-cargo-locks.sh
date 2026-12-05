#!/usr/bin/env bash
# Audit active harnesses as well as the package. Frozen snapshots and the exact
# manifestless warning-regression input remain evidence, rather than projects.
set -euo pipefail

root=$(git rev-parse --show-toplevel)
locks=$(mktemp)
trap 'rm -f "$locks"' EXIT
git -C "$root" ls-files -z -- 'Cargo.lock' '*/Cargo.lock' > "$locks"

status=0
count=0
while IFS= read -r -d '' lock; do
  case "$lock" in
    dev/log/*|docs/case-studies/*/template-snapshots/*|experiments/issue-128/cargo-audit-warnings/Cargo.lock) continue ;;
  esac
  count=$((count + 1))
  directory=.
  if [[ "$lock" == */* ]]; then directory=${lock%/*}; fi
  if [[ ! -f "$root/$lock" || -L "$root/$lock" || ! -f "$root/$directory/Cargo.toml" || -L "$root/$directory/Cargo.toml" ]]; then
    printf '::error::Tracked Cargo project is missing a regular lock or manifest: %q\n' "$lock"
    status=1
    continue
  fi
  printf '::group::Auditing %q\n' "$lock"
  if [[ "$lock" == rust/Cargo.lock ]]; then
    (cd "$root/rust" && bash scripts/audit-lockfile.sh) || status=1
  else
    RUST_LOG=warn cargo audit --file "$root/$lock" --deny warnings || status=1
  fi
  echo '::endgroup::'
done < "$locks"
if [[ "$count" == 0 ]]; then
  echo '::error::No tracked active Cargo lockfiles to audit'
  exit 1
fi
exit "$status"
