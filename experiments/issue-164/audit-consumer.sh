#!/usr/bin/env bash
# Audit a fresh installation of the packed package, without the repository lock.
set -euo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
consumer_dir=$(mktemp -d)
trap 'rm -rf "$consumer_dir"' EXIT

cd "$repo_root/js"
npm pack --ignore-scripts --pack-destination "$consumer_dir" --json > "$consumer_dir/pack.json"
tarball=$(node "$repo_root/scripts/npm-pack-result.mjs" "$consumer_dir/pack.json")

cd "$consumer_dir"
printf '%s\n' '{"name":"browser-commander-consumer-audit","version":"1.0.0","private":true}' > package.json
# Lifecycle scripts and native builds are unnecessary for dependency resolution.
npm install --package-lock-only --ignore-scripts --omit=dev --no-audit "$consumer_dir/$tarball"
node -e 'const lock = require("./package-lock.json"); for (const [path, entry] of Object.entries(lock.packages)) { if (path.endsWith("/command-stream")) console.log(path + ": " + entry.version); }'

# npm ignores library overrides in a fresh consumer. Only the upstream
# meta-language pin may be substituted, and only for pull request validation.
if npm audit --package-lock-only --omit=dev --audit-level=low --json > audit.json; then
  echo 'Fresh consumer audit passed'
  exit 0
fi
cat audit.json
if ! jq -e '
  .auditReportVersion == 2 and
  ([.vulnerabilities[].via[] | objects | .url] ==
    ["https://github.com/advisories/GHSA-rfgr-cjwv-66j6"])
' audit.json >/dev/null; then
  exit 1
fi

action='Ask the meta-language npm maintainer to publish a 0.46.x patch using peggy 5.1.1 or later, then rerun the consumer audit.'
if [[ ${GITHUB_EVENT_NAME:-} != pull_request ]]; then
  echo "::error::$action"
  exit 1
fi

echo "::warning::Fresh consumer blocked by the upstream semver pin. $action Auditing with the repository override on this PR."
jq '.overrides["meta-language@0.46.0"].peggy = "5.1.1"' package.json > patched.json
mv patched.json package.json
npm install --package-lock-only --ignore-scripts --omit=dev --no-audit
npm audit --package-lock-only --omit=dev --audit-level=low
