# CI run history for PR #222

Three CI states between opening the PR and green. Both failures were
root-caused; neither was a defect in the fix.

## 1. First head `73223b63` — changeset check failed (stale base)

Run 49082228464 (JS CI/CD Pipeline), job "Check for Changesets":

```
Found 2 changeset file(s) added by this PR
  - ci-pipeline-signals.md
  - content-index-option.md
##[error]Multiple changesets found in this PR (2).
```

The branch was cut from `74353cdd` (merge of #219), which still carried
`ci-pipeline-signals.md`. Minutes later Auto Release published js 0.37.1
(`dd0fdd97`), which consumed that changeset, and rust v0.23.1 (`20eead7a`).
The validator compares the PR against the new main (`20eead7a`), where the
file no longer exists — so against that base my branch "adds" it back.

Fix: rebase onto `origin/main` (`20eead7a`). The release commits touch only
version strings (the js lockfile diff is the package's own `0.37.0→0.37.1`),
so the rebase is clean and the PR adds exactly one changeset.

## 2. Head `b23a1c04` — Safari tests failed (load-induced flake)

Run 49082625853 (JS CI/CD Pipeline), job "Test (Node.js on ubuntu-26.04)":

- `tests/unit/browser/safari-cookies.test.js` — the suite sets
  `{ timeout: 10000 }`; its first test consumed 8557 ms on the loaded runner,
  so the suite hit the 10 s wall and the remaining tests were cancelled
  ("test did not finish before its parent").
- `tests/unit/browser/safari-profiles.test.js` — one assertion (`0 !== 2`)
  on the same loaded runner.

Why this is not the PR's doing: the fix touches `js/src/elements/content.js`
and its tests, which the Safari profile/cookie suites do not import; the
release commits between main's last CI (`74353cd`, green) and this PR's base
change no dependencies; and every other workflow on the run was green.

Fix: `gh run rerun 49082625853 --failed`, per the repo's own policy for
infrastructure flakiness (#219, run 49027474523 precedent).

## 3. Rerun — green

All 11 workflow runs completed; the head carries 79 check runs (53 success,
25 skipped, 1 neutral, 0 failures) and the PR is MERGEABLE.
