#!/usr/bin/env bash
# Give each smoke suite a fresh Safari application on the disposable runner.
set -euo pipefail

if ! pgrep -x Safari >/dev/null; then
  echo 'Safari has already exited.'
  exit 0
fi

echo 'Stopping Safari left by the preceding smoke suite.'
pkill -TERM -x Safari || true
for _ in {1..10}; do
  if ! pgrep -x Safari >/dev/null; then
    exit 0
  fi
  sleep 1
done

echo '::error::Safari did not exit after the preceding smoke suite.'
exit 1
