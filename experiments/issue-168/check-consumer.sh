#!/usr/bin/env bash
# Resolve a real packed consumer independently of the repository lockfile.
set -euo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
consumer_dir=$(mktemp -d)
trap 'rm -rf "$consumer_dir"' EXIT

cd "$repo_root/js"
npm pack --ignore-scripts --pack-destination "$consumer_dir" --json > "$consumer_dir/pack.json"
tarball=$(node "$repo_root/scripts/npm-pack-result.mjs" "$consumer_dir/pack.json")

cd "$consumer_dir"
# Only the explicitly rebuilt PTY needs scripts. The optional SQLite package
# is installed for dependency resolution, but this consumer never loads it.
# Exercise the common parser with the override tracked by lino-arguments #46
# and lino-env #33 until those packages publish compatible ranges.
printf '%s\n' '{"name":"browser-commander-consumer","version":"1.0.0","private":true,"type":"module","allowScripts":{"node-pty":true,"better-sqlite3":false},"overrides":{"lino-arguments":{"links-notation":"$links-notation"},"lino-env":{"links-notation":"$links-notation"}}}' > package.json
cp "$repo_root/experiments/issue-168/consumer.mjs" ./consumer.mjs
for pair in 3.1.0:0.31.8 3.1.0:0.32.0 3.1.0:0.33.0 4.0.2:0.34.0 4.0.3:0.36.0; do
  command_version=${pair%:*}
  links_version=${pair#*:}
  echo "Checking command-stream $command_version with links-notation $links_version"
  npm install --save-exact --ignore-scripts --no-audit --no-fund "$consumer_dir/$tarball" "command-stream@$command_version" "links-notation@$links_version" lino-arguments@0.4.1
  node --max-old-space-size=256 consumer.mjs "$repo_root/js/tests/fixtures/traces/conformance/expected"
done

# Only the opt-in recording phase needs a working native PTY and render peers.
npm install --ignore-scripts --no-audit --no-fund @xterm/headless@6.0.0 @resvg/resvg-js@2.6.2 gifenc@1.0.3 node-pty@1.1.0
npm rebuild node-pty
cp "$repo_root/experiments/issue-168/capture.mjs" ./capture.mjs
node --max-old-space-size=256 capture.mjs
