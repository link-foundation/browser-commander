# Template comparison

The issue asks for a full file-tree comparison against the four link-foundation
pipeline templates, reuse of every applicable best practice, and reporting of
matching issues in the templates. The four templates were cloned to
`/tmp/opencode/templates/` and compared file-by-file.

- <https://github.com/link-foundation/js-ai-driven-development-pipeline-template>
- <https://github.com/link-foundation/rust-ai-driven-development-pipeline-template>
- <https://github.com/link-foundation/python-ai-driven-development-pipeline-template>
- <https://github.com/link-foundation/cpp-ai-driven-development-pipeline-template>

## Best practices reused here

| Practice | Source | Where it landed |
|---|---|---|
| Rerun infrastructure for unacquired jobs | js template `rerun-unacquired.yml`, rust template `rerun-infrastructure-failures.yml` | `.github/workflows/rerun-unacquired.yml` + `scripts/rerun-unacquired.mjs` |
| `Hosted runner not acquired` gate diagnostic | js/rust/cpp template `check-pipeline-status.sh` | `scripts/check-pipeline-status.sh` |
| Patient link re-check (budget + doubling wait) | js template `recheck-broken-links.mjs` (240s budget, 5s initial wait) | `scripts/check-web-archive.mjs` |
| Dependabot `cooldown: default-days: 7` | all four templates | `.github/dependabot.yml` (all nine entries) |
| `ready_for_review` in PR trigger types | python/cpp templates (and this repository) | already present in browser-commander |

## Gaps in browser-commander that this pull request closes

The templates were ahead of this repository in several places; the gaps were
closed here rather than reported upstream:

1. **No rerun infrastructure.** The js, rust, python and cpp templates all carry
   a rerun workflow for infrastructure failures; browser-commander did not. Added
   `.github/workflows/rerun-unacquired.yml`.
2. **Generic abandoned-job error.** The templates' gate scripts already report
   `Hosted runner not acquired`; browser-commander's folded it into a generic
   "unexpected job results" error. Fixed in `scripts/check-pipeline-status.sh`.
3. **No Dependabot cooldown.** All four templates set a seven-day cooldown;
   browser-commander had none. Added to all nine entries.

## Matching issues found in the templates (reported upstream)

These are the findings from browser-commander that also exist in a template, so
an issue is filed in that template:

1. **rust template — Security workflow red.** `Cargo.lock` pins serde 1.0.229
   (yanked) and serde_json 1.0.154 (vulnerable to RUSTSEC-2026-0649/0650, patched
   in 1.0.157). The dependency-audit run fails with `3 vulnerabilities found` and
   `3 denied warnings found` (the yanked serde trio), and pip audit reports 30
   known vulnerabilities in one package. This is the same yanked-serde finding as
   browser-commander's S3. Confirmed red on run 49010741466 (2026-12-12).
2. **js and rust templates — PR triggers missing `ready_for_review`.** Their
   workflows use `types: [opened, synchronize, reopened]` without
   `ready_for_review`, so marking a draft pull request ready triggers no checks
   until the next push. The python and cpp templates (and browser-commander)
   include `ready_for_review`.

## Deviations from hive-mind best practice, recorded not followed

- **PR trigger types.** hive-mind best practice line 104 says to omit `opened`
  and `reopened`. No repository in the family follows that line, and no workflow
  uses `edited`. Removing them would leave a pull request opened directly with no
  checks. browser-commander keeps `opened, synchronize, reopened,
  ready_for_review`; the deviation is recorded in the PR body.

## Observations not filed as issues

- The templates' rerun workflows set `RUN_SHA` differently (cpp uses
  `${{ github.sha }}`, rust uses `${{ github.event.pull_request.head.sha ||
  github.sha }}`). In a `workflow_run` context neither expression resolves to the
  inspected run's head SHA (`github.event.workflow_run.head_sha` does), but the
  gate job in those workflows checks the rerun workflow's own needs, so the
  practical impact could not be substantiated as a failure and no issue is filed.
- The shared gate scripts (`check-pipeline-status.sh`,
  `check-dependency-graph`, `read-job-cancel-in-progress`) have drifted between
  the templates and this repository. The drift is expected while each repository
  evolves its own pipeline; it is not a defect on its own, so no issue is filed.