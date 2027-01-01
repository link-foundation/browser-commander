#!/usr/bin/env bash
# Pay the hosted image's first-start cost before timing WebDriver sessions.
# Use a disposable profile so every restart test still begins with a clean one.
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/profile"
firefox --version
SECONDS=0
firefox --headless --no-remote --offline --profile "$work/profile" \
  --screenshot "$work/blank.png" about:blank
if [[ ! -s "$work/blank.png" ]]; then
  echo '::error::Firefox exited without rendering about:blank'
  exit 1
fi
echo "Firefox rendered about:blank in ${SECONDS}s with a disposable profile."
