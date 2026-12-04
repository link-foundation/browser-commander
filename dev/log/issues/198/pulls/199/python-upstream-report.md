During the full-tree template comparison for https://github.com/link-foundation/browser-commander/issues/198 (implementation: https://github.com/link-foundation/browser-commander/pull/199), I reproduced a false successful security result in `scripts/check-dependency-graph.sh`.

Observed behavior: After bounded retries the probe reports unknown/unavailable, exits zero on the PR path and skips dependency review. This turns an API outage or insufficient permission into a successful security check. Replacing the response with permission denied (HTTP 403) also exposes classification differences: a plain 403 does not prove that the setting is disabled.

Reproduce from a checkout (no real token or network request; finite retries):

```sh
mkdir -p experiments/dependency-graph-probe/bin
cat > experiments/dependency-graph-probe/bin/gh <<'SH'
#!/bin/sh
echo 'service unavailable (HTTP 503)' >&2
exit 1
SH
chmod +x experiments/dependency-graph-probe/bin/gh
PATH="$PWD/experiments/dependency-graph-probe/bin:$PATH" REPO=owner/repo DEPENDENCY_GRAPH_ATTEMPTS=1 DEPENDENCY_GRAPH_RETRY_SECONDS=0 DEPENDENCY_GRAPH_RETRY_DELAY_SECONDS=0 GITHUB_EVENT_NAME=pull_request GITHUB_REPOSITORY=owner/repo GITHUB_SHA=head GITHUB_BASE_SHA=base GITHUB_HEAD_SHA=head bash scripts/check-dependency-graph.sh
```

Expected: enable review after a confirmed successful comparison; skip only a positively established repository prerequisite on PRs; fail unknown/permission/network outcomes after bounded retries. Main and scheduled runs must fail with explicit administrator instructions when a required graph setting is disabled. Print raw answers only in default-off verbose mode.

Workaround: require the probe on all events (`--require` where supported), and retry the run after correcting connectivity/permissions. Keep independent lockfile audits enabled.

Suggested code change: classify rate limits/5xx/network errors separately, require explicit setting evidence before declaring disabled, and exit nonzero for unknown on the PR path too. Add mocked 403, 429, 503, connection reset, disabled-setting, recovery and success regression cases. Browser Commander has focused reproductions in `js/tests/unit/scripts/issue-198-security.test.js` and a shared `scripts/check-dependency-graph.sh` implementation.

The pinned security workflow also has an invalid local action reference at `.github/workflows/security.yml:80`: `uses: $/.github/actions/artifact`. It should be `uses: ./.github/actions/artifact`; run actionlint against the entire workflow tree to catch this independently.

Pinned source and complete tree are retained under `dev/log/issues/198/pulls/199/templates/python/` in PR 199. This report does not imply the package dependency audits are disabled; the missing gate is dependency change review.
