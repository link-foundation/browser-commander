#!/usr/bin/env bash
set -euo pipefail

report=$(mktemp)
metadata=$(mktemp)
trap 'rm -f "$report" "$metadata"' EXIT

if RUST_LOG=warn cargo audit --file Cargo.lock --deny warnings --json > "$report"; then
  echo 'Cargo.lock passed the strict RustSec audit.'
  exit 0
else
  audit_status=$?
fi

cat "$report"
if [[ "$audit_status" != 1 ]]; then
  exit "$audit_status"
fi

# Scan the complete lock, including optional WebDriver dependencies, on every
# event. A version finding is inapplicable only with proof that its affected
# code is disabled even with every Browser Commander feature enabled.
if ! findings=$(jq -e -c -s '
  def finding: [.advisory.id, .package.name, .package.version];
  select(length == 1) | .[0] |
  select((.vulnerabilities.list | type) == "array" and (.warnings | type) == "object") |
  select(.vulnerabilities.count == (.vulnerabilities.list | length)) |
  [.vulnerabilities.list[] | ["vulnerability", finding]] +
  [.warnings | to_entries[] | .key as $kind | .value[] | [$kind, finding]]
' "$report"); then
  exit "$audit_status"
fi

cookie='["vulnerability", ["RUSTSEC-2026-0594", "cookie", "0.16.2"]]'
if jq -e --argjson cookie "$cookie" '. == [$cookie]' <<< "$findings" > /dev/null; then
  # No compilation. Resolve every feature and target, rather than assuming a
  # dependency's defaults or trusting a cached feature list. Metadata failures
  # and unknown/new features fail closed. Set CI_SCRIPTS_DEBUG=1 for the proof.
  cargo metadata --locked --all-features --format-version 1 > "$metadata"
  if [[ "${CI_SCRIPTS_DEBUG:-0}" == 1 ]]; then
    jq '.resolve.nodes[] | select(.id | endswith("#cookie@0.16.2"))' "$metadata"
  fi
  node scripts/check-cookie-features.mjs "$metadata"
  RUST_LOG=warn cargo audit --file Cargo.lock --deny warnings --ignore RUSTSEC-2026-0594
  exit 0
fi

exit "$audit_status"
