During the full-tree template comparison for https://github.com/link-foundation/browser-commander/issues/198 (implementation: https://github.com/link-foundation/browser-commander/pull/199), I reproduced a false successful security result in `scripts/check-dependency-review-support.sh`.

Observed behavior: The probe exits zero and emits supported=false, labelling every 403 as a disabled graph. A 403 can instead be an insufficient token scope or abuse/secondary-rate-limit response. The body is discarded, so these cannot be distinguished.

Reproduce from a checkout (no real token or network request; finite retries):

```sh
mkdir -p experiments/dependency-graph-probe/bin
cat > experiments/dependency-graph-probe/bin/curl <<'SH'
#!/bin/sh
printf 403
SH
chmod +x experiments/dependency-graph-probe/bin/curl
PATH="$PWD/experiments/dependency-graph-probe/bin:$PATH" GITHUB_TOKEN=test GITHUB_REPOSITORY=owner/repo BASE_SHA=base HEAD_SHA=head bash scripts/check-dependency-review-support.sh
```

Expected: enable review after a confirmed successful comparison; skip only a positively established repository prerequisite on PRs; fail unknown/permission/network outcomes after bounded retries. Main and scheduled runs must fail with explicit administrator instructions when a required graph setting is disabled. Print raw answers only in default-off verbose mode.

Workaround: require the probe on all events (`--require` where supported), and retry the run after correcting connectivity/permissions. Keep independent lockfile audits enabled.

Suggested code change: classify rate limits/5xx/network errors separately, require explicit setting evidence before declaring disabled, and exit nonzero for unknown on the PR path too. Add mocked 403, 429, 503, connection reset, disabled-setting, recovery and success regression cases. Browser Commander has focused reproductions in `js/tests/unit/scripts/issue-198-security.test.js` and a shared `scripts/check-dependency-graph.sh` implementation.

Pinned source and complete tree are retained under `dev/log/issues/198/pulls/199/templates/cpp/` in PR 199. This report does not imply the package dependency audits are disabled; the missing gate is dependency change review.
