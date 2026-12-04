"""Report independently reproduced shared template defects, preserving API evidence."""
import json
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[2]
evidence = root / 'dev/log/issues/198/pulls/199'
for language in ('js', 'rust', 'python', 'cpp'):
    repo = f'link-foundation/{language}-ai-driven-development-pipeline-template'
    search = subprocess.run(['gh', 'search', 'issues', '--repo', repo, '--state', 'open', 'dependency graph unknown'], capture_output=True, text=True, check=True)
    (evidence / f'{language}-related-template-issues.txt').write_text(search.stdout)
    path = 'scripts/check-dependency-review-support.sh' if language == 'cpp' else 'scripts/check-dependency-graph.sh'
    if language == 'cpp':
        reproduction = '''mkdir -p experiments/dependency-graph-probe/bin
cat > experiments/dependency-graph-probe/bin/curl <<'SH'
#!/bin/sh
printf 403
SH
chmod +x experiments/dependency-graph-probe/bin/curl
PATH="$PWD/experiments/dependency-graph-probe/bin:$PATH" GITHUB_TOKEN=test GITHUB_REPOSITORY=owner/repo BASE_SHA=base HEAD_SHA=head bash scripts/check-dependency-review-support.sh
'''
        actual = 'The probe exits zero and emits supported=false, labelling every 403 as a disabled graph. A 403 can instead be an insufficient token scope or abuse/secondary-rate-limit response. The body is discarded, so these cannot be distinguished.'
    else:
        command = 'bash scripts/check-dependency-graph.sh base head'
        if language == 'python':
            command = 'GITHUB_EVENT_NAME=pull_request GITHUB_REPOSITORY=owner/repo GITHUB_SHA=head GITHUB_BASE_SHA=base GITHUB_HEAD_SHA=head bash scripts/check-dependency-graph.sh'
        reproduction = f'''mkdir -p experiments/dependency-graph-probe/bin
cat > experiments/dependency-graph-probe/bin/gh <<'SH'
#!/bin/sh
echo 'service unavailable (HTTP 503)' >&2
exit 1
SH
chmod +x experiments/dependency-graph-probe/bin/gh
PATH="$PWD/experiments/dependency-graph-probe/bin:$PATH" REPO=owner/repo DEPENDENCY_GRAPH_ATTEMPTS=1 DEPENDENCY_GRAPH_RETRY_SECONDS=0 DEPENDENCY_GRAPH_RETRY_DELAY_SECONDS=0 {command}
'''
        actual = 'After bounded retries the probe reports unknown/unavailable, exits zero on the PR path and skips dependency review. This turns an API outage or insufficient permission into a successful security check. Replacing the response with permission denied (HTTP 403) also exposes classification differences: a plain 403 does not prove that the setting is disabled.'
    extra = ''
    if language == 'python':
        extra = '\nThe pinned security workflow also has an invalid local action reference at `.github/workflows/security.yml:80`: `uses: $/.github/actions/artifact`. It should be `uses: ./.github/actions/artifact`; run actionlint against the entire workflow tree to catch this independently.\n'
    if language == 'js':
        extra = '\nThe archive scanner starts one secretlint process per tar member. The four complete template evidence archives in our reproduction contain 1,856 files. Batch complete decoded members into bounded input buffers (including each member name) so archive coverage does not consume the entire job budget. Preserve aggregate decompression, nesting and entry-count limits.\n'
    body = f'''During the full-tree template comparison for https://github.com/link-foundation/browser-commander/issues/198 (implementation: https://github.com/link-foundation/browser-commander/pull/199), I reproduced a false successful security result in `{path}`.

Observed behavior: {actual}

Reproduce from a checkout (no real token or network request; finite retries):

```sh
{reproduction}```

Expected: enable review after a confirmed successful comparison; skip only a positively established repository prerequisite on PRs; fail unknown/permission/network outcomes after bounded retries. Main and scheduled runs must fail with explicit administrator instructions when a required graph setting is disabled. Print raw answers only in default-off verbose mode.

Workaround: require the probe on all events (`--require` where supported), and retry the run after correcting connectivity/permissions. Keep independent lockfile audits enabled.

Suggested code change: classify rate limits/5xx/network errors separately, require explicit setting evidence before declaring disabled, and exit nonzero for unknown on the PR path too. Add mocked 403, 429, 503, connection reset, disabled-setting, recovery and success regression cases. Browser Commander has focused reproductions in `js/tests/unit/scripts/issue-198-security.test.js` and a shared `scripts/check-dependency-graph.sh` implementation.
{extra}
Pinned source and complete tree are retained under `dev/log/issues/198/pulls/199/templates/{language}/` in PR 199. This report does not imply the package dependency audits are disabled; the missing gate is dependency change review.
'''
    file = evidence / f'{language}-upstream-report.md'
    file.write_text(body)
    result = subprocess.run(['gh', 'issue', 'create', '--repo', repo, '--title', 'Dependency graph probe can skip security review after an inconclusive API response', '--body-file', str(file)], capture_output=True, text=True, check=True)
    (evidence / f'{language}-upstream-report.url').write_text(result.stdout)
    print(language, result.stdout.strip(), flush=True)
