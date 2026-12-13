# Issue #218 / PR #219: CI/CD false positives, false negatives, warnings and errors

Issue: <https://github.com/link-foundation/browser-commander/issues/218>.
Pull request: <https://github.com/link-foundation/browser-commander/pull/219>.

The issue asks for every false positive, false negative, warning and error in the
CI/CD runs on `main` to be checked and fixed, for the four link-foundation
pipeline templates to be compared against (reusing every best practice that
applies), for matching issues to be reported in the templates, and for the whole
thing to land in this single pull request. Two of the thirteen runs listed in the
issue were red; the green runs carried the warnings and gaps below.

## Contents

| Path                                    | What it holds                                                                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `analysis/requirements.md`              | Every requirement from the issue and where it is met                                                                |
| `analysis/signals.md`                   | Every signal found, classified false positive / false negative / warning / real finding, with run IDs and log lines |
| `analysis/template-comparison.md`       | Gaps against the four link-foundation templates, and what was reused                                                |
| `analysis/root-causes-and-solutions.md` | Root cause, fix, and guarding test for every signal and gap; what remains for maintainers                           |
| `evidence/issue-218.md`                 | The issue body, verbatim                                                                                            |
| `evidence/main-run-history.txt`         | The recent `main` runs as JSON-derived lines                                                                        |
| `evidence/rust-unacquired-job.log`      | Run 48168869204: the abandoned macos-26 job and the gate failure                                                    |
| `evidence/links-transient.log`          | Run 48168869041: the chromium.googlesource.com 503 and the single re-check                                          |
| `evidence/security-yanked.log`          | Run 48788963670: the yanked serde 1.0.229 and the weekly schedule history                                           |
| `evidence/codeql-reorder.log`           | Run 49027474507: the dismissed NSS findings and the re-ordered data-flow messages                                   |
| `evidence/zizmor-ref-mismatch.log`      | Run 49027474523: the stale dtolnay pins and the dispatched verification run                                         |

## Outcome in short

- **Two red runs on `main`, both false positives, both fixed:**
  - Rust CI/CD Pipeline (run 48168869204) went red because GitHub never handed
    the macos-26 job to a hosted runner. No code ran. The status gate now names
    the condition (`Hosted runner not acquired`) instead of reporting a generic
    "unexpected job results", and a new `rerun-unacquired.yml` workflow confirms
    the failure through the jobs API and reruns the run, at most twice, only when
    no job that ran steps failed.
  - Broken Link Checker (run 48168869041) went red for a chromium.googlesource.com
    503 that recovered within minutes. `check-web-archive.mjs` now retries transient
    answers with a doubling wait within a shared budget, so a host that recovers a
    minute after lychee gave up is no longer judged broken.
- **One real finding, fixed:** serde 1.0.229 (and serde_core, serde_derive) were
  yanked from crates.io, turning every cargo-audit run red. All three lockfiles
  move to 1.0.230, the latest non-yanked release.
- **A gap against the templates, closed:** Dependabot had no cooldown. All nine
  entries now wait seven days after a release before proposing it, so a
  compromised or yanked release is usually found before it reaches the pipeline.
- **Consistency and policy refinements:** the python.yml build job states
  `!cancelled()` like every other needs-based job; the workflow-policy checker
  accepts a run-scoped non-cancellable concurrency group for jobs that keep no
  checkout credential; `tests/fixtures/` is routed to the js/python/rust test
  scopes.
- **Two false positives found during delivery, fixed:** the CodeQL gate rejected
  the already-dismissed NSS SHA-1 findings because GitHub re-orders data-flow paths
  when it ingests a run, so the dismissed instance message listed the same flows in
  a different order than the SARIF of the same commit — the gate now compares the
  flow lines as a sorted multiset, honouring the dismissal while staying exactly as
  strict about the flow set, rule, location, ref and commit. And zizmor's
  ref-version-mismatch audit failed all 13 `dtolnay/rust-toolchain` pins because the
  floating `v1` tag had moved; every pin now names the commit `v1` points to.
- **Template issues:** matching findings are filed in the template repositories
  (see `analysis/template-comparison.md` for what was found and reported).
- **Follow-up, out of scope for this PR:** a Dependabot Health workflow
  (hive-mind best practice #17, issue #4055) is still missing; noted in the PR body.

Every fix carries a test or check that fails if the problem returns. The five
unrelated unit-test failures seen locally (changed-files, changeset-formatter,
command-stream-errexit, consumer-script-policy, release packages) are environment
artifacts — this machine runs node 20.15.1 and git 2.34.1, while CI runs node
26.14.0 — and reproduce identically on a clean tree.
