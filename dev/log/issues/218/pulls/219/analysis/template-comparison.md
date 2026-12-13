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

| Practice                                       | Source                                                                                | Where it landed                                                           |
| ---------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Rerun infrastructure for unacquired jobs       | js template `rerun-unacquired.yml`, rust template `rerun-infrastructure-failures.yml` | `.github/workflows/rerun-unacquired.yml` + `scripts/rerun-unacquired.mjs` |
| `Hosted runner not acquired` gate diagnostic   | js/rust/cpp template `check-pipeline-status.sh`                                       | `scripts/check-pipeline-status.sh`                                        |
| Patient link re-check (budget + doubling wait) | js template `recheck-broken-links.mjs` (240s budget, 5s initial wait)                 | `scripts/check-web-archive.mjs`                                           |
| Dependabot `cooldown: default-days: 7`         | all four templates                                                                    | `.github/dependabot.yml` (all nine entries)                               |
| `ready_for_review` in PR trigger types         | python/cpp templates (and this repository)                                            | already present in browser-commander                                      |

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

1. **rust template — yanked serde 1.0.229**, filed as
   [rust-ai-driven-development-pipeline-template#320](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/320).
   `Cargo.lock` pins serde 1.0.229, serde_core 1.0.229 and serde_derive 1.0.229,
   all yanked from crates.io, so `cargo audit --deny warnings` reports three
   denied yanked warnings and the Cargo audit job fails. This is the same finding
   as browser-commander's S3. Confirmed on Security run 49010741466 (2026-12-12),
   which fails with `3 denied warnings found!` naming the serde trio. The
   serde_json 1.0.154 vulnerability (RUSTSEC-2026-0649/0650) is a separate,
   already-tracked finding (rust template #312); clearing it does not clear the
   yanked serde warnings, so both moves are needed.

The other browser-commander findings have no matching template issue: the
templates are ahead of this repository on rerun infrastructure, the `Hosted runner
not acquired` diagnostic, the Dependabot cooldown and the patient link re-check
(see the gaps closed above), so there is nothing to report upstream for them.

## Deviations from hive-mind best practice, recorded not followed

- **PR trigger types.** hive-mind best practice line 104 says to omit `opened`
  and `reopened`. No repository in the family follows that line, and no workflow
  uses `edited`. Removing them would leave a pull request opened directly with no
  checks. browser-commander keeps `opened, synchronize, reopened,
ready_for_review`; the deviation is recorded in the PR body.

## Observations not filed as issues

- **js and rust templates lack `ready_for_review` in PR trigger types.** Their
  workflows use `types: [opened, synchronize, reopened]`, so marking a draft pull
  request ready triggers no checks until the next push. The python and cpp
  templates (and browser-commander) include `ready_for_review`. This is a
  template-only gap — browser-commander already has the trigger — so it is not
  "the same issue" the issue asks to report, and no issue is filed.
- **python template gate lacks the `Hosted runner not acquired` diagnostic.** Its
  `check-pipeline-status.sh` folds an unacquired job's `abandoned` result into a
  generic "Pipeline failed" error. But the python template carries
  `rerun-unacquired.yml`, which reruns unacquired jobs automatically, so the run
  recovers on its own and the generic message is cosmetic. No issue is filed.
- **rust template pip audit reports 30 known vulnerabilities in one package**
  (Security run 49010741466). This is a separate python-dependency finding, not
  the yanked-serde issue, and is left to the template's own dependency updates.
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
