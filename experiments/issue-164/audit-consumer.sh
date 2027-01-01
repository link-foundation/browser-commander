#!/usr/bin/env bash
# Audit a fresh installation of the packed package, without the repository lock.
set -euo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
consumer_dir=$(mktemp -d)
trap 'rm -rf "$consumer_dir"' EXIT

cd "$repo_root/js"
npm pack --pack-destination "$consumer_dir" --json > "$consumer_dir/pack.json"
tarball=$(node "$repo_root/scripts/npm-pack-result.mjs" "$consumer_dir/pack.json")

cd "$consumer_dir"
printf '%s\n' '{"name":"browser-commander-consumer-audit","version":"1.0.0","private":true}' > package.json
# Exercise the same dependency tree in PRs and releases, without consumer
# overrides or install scripts. A lock alone cannot prove the runner shipped.
npm install --ignore-scripts --omit=dev --no-audit "$consumer_dir/$tarball"
npm audit --package-lock-only --omit=dev --audit-level=low
node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runCommand } from './node_modules/browser-commander/src/utilities/subprocess.js';

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
for (const path of Object.keys(lock.packages)) {
  assert.doesNotMatch(path, /\/(command-stream|meta-language)$/);
}
const result = await runCommand(process.execPath, ['-p', 'process.argv[1]', 'a b']);
assert.equal(result.stdout.trim(), 'a b');
console.log('Fresh consumer audit and standalone process runner passed');
NODE
