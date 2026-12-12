# Requirements and where each is met

The issue body (`evidence/issue-218.md`) asks for five things. Each is addressed
below, with the files and checks that carry it.

## 1. Check every false positive, false negative, warning and error, and fix them all

The signals are inventoried and classified in `analysis/signals.md`. The two red
runs on `main` and the warnings/gaps in the green runs are each traced to a root
cause in `analysis/root-causes-and-solutions.md`, and each fix has a guarding test:

| Signal | Fix | Guarding test |
|---|---|---|
| Rust run red: macos-26 job never acquired a runner | `scripts/check-pipeline-status.sh` names the condition; `.github/workflows/rerun-unacquired.yml` + `scripts/rerun-unacquired.mjs` confirm and rerun | `js/tests/unit/scripts/check-pipeline-status.test.js`, `js/tests/unit/scripts/ci-job-scopes.test.js` (rerun wiring) |
| Links run red: transient 503 judged broken | `scripts/check-web-archive.mjs` retries transient answers with a doubling wait | `js/tests/unit/scripts/check-web-archive.test.js` |
| Security red: yanked serde 1.0.229 | `rust/Cargo.lock`, `experiments/playwright-harness/Cargo.lock`, `experiments/trace-harness/Cargo.lock` move to 1.0.230 | `bash scripts/audit-cargo-locks.sh` (passes locally) |
| Dependabot has no cooldown | `.github/dependabot.yml` adds `cooldown: default-days: 7` to all nine entries | reviewed against the four templates |
| python.yml build job missing `!cancelled()` | `.github/workflows/python.yml` states it like every sibling | `node scripts/check-ci-workflows.mjs` |
| Concurrency rule too strict for credential-less jobs | `scripts/check-ci-workflows.mjs` accepts a run-scoped non-cancellable group | `js/tests/unit/scripts/ci-workflow-policy.test.js`, `js/tests/unit/scripts/ci-security-policy.test.js` |
| `tests/fixtures/` not routed to test scopes | `scripts/ci-job-scopes.mjs` routes shared fixtures | `js/tests/unit/scripts/ci-job-scopes.test.js` |

## 2. Compare against the four templates and reuse every best practice

The four templates are cloned and compared file-by-file in
`analysis/template-comparison.md`. Best practices reused here: the rerun
infrastructure shape (from the js template), the Dependabot cooldown (present in
all four templates), the patient link re-check (the js template's
`recheck-broken-links.mjs` budget/wait defaults), and the workflow-policy
concurrency rule. Deviations from hive-mind best practice #17 / line 104 (PR
trigger types) are documented rather than followed, because no repo in the family
follows that line and removing `opened`/`reopened` would leave directly-opened
pull requests with no checks.

## 3. Report matching issues in the templates

`analysis/template-comparison.md` lists every matching finding and the template
issue filed for it. The rust template's Security workflow is confirmed red on the
same yanked serde 1.0.229 (run 49010741466), plus a pip-audit failure; the js and
rust templates lack `ready_for_review`; the python and cpp templates carry the
`RUN_SHA`-fallback trap; and the `check-pipeline-status` /
`check-dependency-graph` / `read-job-cancel-in-progress` scripts have drifted from
this repository's versions.

## 4. Follow hive-mind CI/CD-BEST-PRACTICES.md

Each best practice that applies is either followed or its deviation is recorded
with a reason (see `analysis/template-comparison.md`). The hive-mind report for
this investigation is filed as link-assistant/hive-mind issue #4286; it is not
re-filed here.

## 5. Everything in this single pull request

All changes land on branch `issue-218-ba4c40836e13`, which is the head of PR #219.
The `.gitkeep` placeholder added for PR creation is removed as part of this
delivery.