# Root causes and solutions

Each signal from `analysis/signals.md`, its root cause, the fix, and the check
that fails if the problem returns.

## S1. Rust run red: macos-26 job never acquired a runner

**Root cause.** GitHub could not provide a hosted macOS runner, so it gave up on
the `Test (macos-26)` job before any runner started (`runner_name: ""`, zero
steps, `conclusion: cancelled`). The needs result for such a job surfaces as
`abandoned`. `scripts/check-pipeline-status.sh` treated `abandoned` as an
unrecognized result and failed the run with a generic "unexpected job results"
error, which reads like a code failure and gives a maintainer nothing to act on.

**Fix.**

- `scripts/check-pipeline-status.sh` now separates `abandoned` from other
  unexpected results and reports it as `::error title=Hosted runner not acquired::`,
  naming the jobs and stating that no code ran. `skipped` remains a known, OK
  result, so a skipped rerun job does not fail the gate. The gate makes no API
  call.
- `.github/workflows/rerun-unacquired.yml` (new) watches all eleven workflow
  display names with a `workflow_run` trigger and reruns a failed run through
  `scripts/rerun-unacquired.mjs`, which confirms the failure authoritatively via
  the jobs API: the run must still be the newest of its workflow/branch/event,
  `run_attempt < 3`, no job that ran steps failed, and the failed job must have
  no runner and no steps. A real failure is never rerun, because rerunning cannot
  turn it green. The job keeps no checkout credential and uses a run-scoped
  non-cancellable concurrency group.

**Guarding tests.** `js/tests/unit/scripts/check-pipeline-status.test.js` pins the
`abandoned` expectations and the `Hosted runner not acquired` annotation;
`js/tests/unit/scripts/ci-job-scopes.test.js` pins the rerun wiring (watched
names, `pipeline-status` needs `rerun`, `selectJobs` throws for it).

## S2. Links run red: transient 503 judged broken

**Root cause.** lychee rejected a chromium.googlesource.com URL with 503.
`scripts/check-web-archive.mjs` re-checked it exactly once, about a second later,
hit the same 503, and judged it `transient` (unverifiable), which fails the gate.
The host recovered within minutes. One re-check seconds after lychee gave up is
not patient enough for a host that recovers on the order of minutes.

**Fix.** `scripts/check-web-archive.mjs` retries transient answers (no answer,
429, or any 5xx) with a doubling wait — up to six attempts per URL, initial wait
five seconds, waits sharing a 240-second budget across all rejected URLs so a mass
outage cannot run the job into its `timeout-minutes` backstop. A definitive answer
(2xx, or any 4xx other than 429) ends the loop at once. The verdict still fails
closed for a host that is still down after every round, with a distinct
`Link verification incomplete` diagnostic. The budget and doubling-wait defaults
match the js template's `recheck-broken-links.mjs`.

**Guarding tests.** `js/tests/unit/scripts/check-web-archive.test.js` pins the
backoff sequence (`[5000, 10000]`), the early exit on a definitive answer, the
six-round ceiling, and the fail-closed verdict for a host that stays down.

## S3. Security red: yanked serde 1.0.229

**Root cause.** serde 1.0.229, serde_core 1.0.229 and serde_derive 1.0.229 were
yanked from crates.io between 2026-12-08 and 2026-12-11. Every lockfile pinning
1.0.229 fails `cargo audit --deny warnings` with three denied yanked warnings. The
yank is a registry-side event, so it turned every branch red at once, including
Dependabot pull requests that never touched a lockfile. The
`rust/scripts/audit-lockfile.sh` exception path (which tolerates only the single
cookie RUSTSEC-2026-0594 finding) does not apply, because the three yanked
warnings make the finding set larger than that one entry.

**Fix.** `rust/Cargo.lock`, `experiments/playwright-harness/Cargo.lock` and
`experiments/trace-harness/Cargo.lock` move serde/serde_core/serde_derive to
1.0.230, the latest non-yanked release (1.0.229 is yanked). `bash
scripts/audit-cargo-locks.sh` passes locally after the bump.

**Guarding check.** `bash scripts/audit-cargo-locks.sh` (run by the Security
workflow) fails if a yanked or vulnerable crate returns to a lockfile.

## S4. Weekly Security schedule failures

**Root cause.** New advisories landed against unchanged lockfiles over five
consecutive weeks (libsqlite3-sys, serde_json 1.0.154, cookie 0.16.2), and the
yanked serde 1.0.229 is the current blocker. libsqlite3-sys and serde_json are
already fixed on main; cookie 0.16.2 is handled by the documented exception path
in `rust/scripts/audit-lockfile.sh`.

**Fix.** The yanked serde is cleared by S3. Once this pull request merges, the
weekly schedule run is green again (assuming no new advisory lands before the
next Monday). The Dependabot cooldown (S6) reduces the chance that a compromised
or yanked release reaches the pipeline in the first place.

## S5. Feature Parity Matrix November failures

**Root cause.** Real test failures in `Fingerprint Parity (real Chrome)` on Nov
16, 23 and 30. Resolved before this pull request; parity is green on every run
since. Recorded for completeness, no change needed here.

## S6. Dependabot has no cooldown

**Root cause.** `.github/dependabot.yml` had no `cooldown` on any of its nine
entries, so a new release could be proposed the day it was published — the
serde 1.0.229 situation in S3. All four link-foundation templates set
`cooldown: default-days: 7`.

**Fix.** All nine entries now carry `cooldown: default-days: 7`, with a comment
explaining the serde 1.0.229 rationale.

## S7. python.yml build job missing `!cancelled()`

**Root cause.** The `build` job gated on the two needs-result comparisons without
leading with `!cancelled()`, unlike every other needs-based job in the repository.

**Fix.** `.github/workflows/python.yml` now states `!cancelled() &&` before the
result comparisons, so cancellation propagates through the job graph the same way
everywhere. No test pinned the old string.

## S8. Workflow-policy concurrency rule too strict for credential-less jobs

**Root cause.** `scripts/check-ci-workflows.mjs` required every non-cancellable
job to use the main-writer concurrency group. That is correct for jobs that retain
checkout credentials, but the new rerun workflow keeps no checkout credential and
only calls the API, so a run-scoped non-cancellable group is the right shape.

**Fix.** The main-writer requirement now applies only to jobs retaining checkout
credentials (`persist-credentials: true`); credential-less non-cancellable jobs get
a run-scoped non-cancellable group. Implemented and tested in both directions.

**Guarding tests.** `js/tests/unit/scripts/ci-workflow-policy.test.js` and
`js/tests/unit/scripts/ci-security-policy.test.js` pin both directions.

## S9. `tests/fixtures/` not routed to the test scopes

**Root cause.** `scripts/ci-job-scopes.mjs` did not route the shared
`tests/fixtures/` tree to the js, python and rust test scopes.

**Fix.** `sharedFixtures = /^tests\/fixtures\//` is routed to the js/python/rust
test scopes only. The Safari e2e scope does not consume root fixtures, and the
rust `test` job runs `rust/tests/safari_cookies.rs` via cargo test.

**Guarding test.** `js/tests/unit/scripts/ci-job-scopes.test.js` pins the routing.

## S10. PR trigger types (documented deviation)

hive-mind best practice line 104 says to omit `opened` and `reopened`. No
repository in the family follows that line, and no workflow uses `edited`.
Removing `opened`/`reopened` would leave a pull request opened directly with no
checks. The trigger types are kept as `opened, synchronize, reopened,
ready_for_review`, and the deviation is recorded in the PR body.

## S11. CodeQL gate rejects re-ordered multi-flow dismissals

**Root cause.** `scripts/check-codeql-results.mjs` matched a dismissed alert to a
SARIF finding with an exact `instance.message.text` comparison. GitHub re-orders
the data-flow paths when it ingests a CodeQL run into an alert instance, so the
dismissed instance message for a multi-flow finding — the firefox-nss.js NSS SHA-1
key derivation, alerts #24 and #25 — lists the same flows in a different order than
the SARIF of the same merge commit (`82143d91`). The exact comparison rejected the
valid false-positive dismissal and failed the gate. Single-flow findings (alert
#26, eight identical flows) were unaffected because their order is irrelevant.

**Fix.** Compare the message flow lines as a sorted multiset (`sameMessageLines`)
so a reviewed dismissal still matches when only the enumeration order differs; an
added, removed or reworded flow still fails the match. Every other dismissal
condition — state, reason, comment, reviewer, tool version, rule, ref, commit sha,
category and location — is unchanged, so the gate stays exactly as strict as before
about what a dismissal must prove.

**Guarding test.** `js/tests/unit/scripts/check-codeql-results.test.js` pins that a
re-ordered multi-flow dismissal is honoured and that a reworded flow still fails.

## S12. zizmor ref-version-mismatch: stale dtolnay pin

**Root cause.** Five workflows pin `dtolnay/rust-toolchain` by commit hash with a
`# v1` comment, but the pins still named the commit the floating `v1` tag pointed
to when they were written (`683b588`, toolchain 1.99.1). The tag had since moved
to `d915a31d3cb6` (toolchain 1.100.1), so zizmor's `ref-version-mismatch` audit
failed all 13 pins. The audit only runs online, which is why it was not caught by
the offline local reproduction.

**Fix.** Update all 13 pins in the five workflow files to the commit `v1` now
points to, keeping the `# v1` comment — the same shape Dependabot's github-actions
updater produces. Both zizmor audits pass locally in online mode (exit 0).

## What remains for maintainers

- **Dependabot Health workflow** (hive-mind best practice #17, hive-mind issue
  #4055) is still missing from this repository. It is out of scope for this pull
  request and is listed as a follow-up in the PR body.
- The five unrelated local unit-test failures (changed-files,
  changeset-formatter, command-stream-errexit, consumer-script-policy, release
  packages) are environment artifacts (node 20.15.1 / git 2.34.1 locally, node
  26.14.0 in CI) and reproduce identically on a clean tree; they are not fixed
  here.
