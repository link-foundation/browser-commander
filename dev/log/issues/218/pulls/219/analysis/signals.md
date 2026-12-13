# Signal classification

Every signal is classified as **false positive** (the run or check is wrong),
**false negative** (a real problem the checks missed), **warning** (noise or a
gap that does not fail a run but should be addressed), or **real finding** (the
check is right and something needs fixing). Run IDs and log lines are in
`evidence/`.

## Part A — signals from the CI runs

### S1. Rust CI/CD Pipeline red — false positive

Run 48168869204, `main` @ `4ff9baf`, 2026-12-08. The `Test (macos-26)` job has
`conclusion: cancelled`, `runner_name: ""` and zero steps: GitHub never handed
the job to a hosted runner, so no code ran. The needs result surfaces as
`abandoned`, and `check-pipeline-status.sh` folded it into the generic
`Pipeline has unexpected job results: test (abandoned)` error, which reads like a
code failure. The commit is untested on macOS, not broken on it. Every other job
in the run succeeded or was skipped.

### S2. Broken Link Checker red — false positive

Run 48168869041, `main` @ `4ff9baf`, 2026-12-08. lychee rejected
`[503] https://chromium.googlesource.com/chromium/src/+/HEAD/docs/enterprise/policies.md`.
`check-web-archive.mjs` re-checked it once, about a second later, hit the same
503, and judged it `transient` (unverifiable), which fails the gate. The host
recovered within minutes — the URL answers 200 now. A 5xx is the server saying
the problem is on its side; one re-check seconds after lychee gave up is not
patient enough.

### S3. Security red on a Dependabot pull request — real finding

Run 48788963670, branch `dependabot/github_actions/actions-dac03081b4`,
2026-12-11. cargo-audit reports `3 denied warnings found!` — serde 1.0.229,
serde_core 1.0.229 and serde_derive 1.0.229 were yanked from crates.io. The yank
happened between the 2026-12-08 push run (Security 48168869302, success) and this
run, so it turned every branch red at once, including Dependabot pull requests
that never touched a lockfile. The check is right: a yanked release should not be
in a lockfile.

### S4. Weekly Security schedule failures — real findings, mostly already cleared

Five consecutive weekly failures (Nov 9, 16, 23, 30 and Dec 7), plus Oct 26, as
new advisories landed against unchanged lockfiles:

- Nov 9: `RUSTSEC-2026-0459` on libsqlite3-sys (patched in 0.39.0) — fixed on main.
- Dec 7: `RUSTSEC-2026-0649` and `RUSTSEC-2026-0650` on serde_json 1.0.154
  (patched in 1.0.157) — fixed on main; `RUSTSEC-2026-0594` on cookie 0.16.2,
  which `rust/scripts/audit-lockfile.sh` tolerates only after
  `scripts/check-cookie-features.mjs` proves the affected code is disabled.
- The remaining blocker is the yanked serde 1.0.229 (S3), which this pull
  request clears. Once merged, the schedule run is green again (assuming no new
  advisory lands before the next Monday).

### S5. Feature Parity Matrix November failures — real findings, already cleared

Three failures on Nov 16, 23 and 30 (runs 43878114858, 45211613794,
46467828039). The Nov 30 run failed in `Fingerprint Parity (real Chrome)`, a real
test failure, not an infrastructure problem. Parity is green on every run since
(Dec 8 and Dec 11), so these were resolved before this pull request. They are
recorded here because the issue asks for every signal to be checked.

## Part B — gaps and warnings found during the comparison

### S6. Dependabot has no cooldown — warning / gap

`.github/dependabot.yml` had no `cooldown` on any of its nine entries. All four
link-foundation templates set `cooldown: default-days: 7`. Without a cooldown a
compromised or yanked release can be proposed the day it is published — exactly
the serde 1.0.229 situation in S3. Fixed by adding the cooldown to all nine
entries.

### S7. python.yml build job missing `!cancelled()` — warning / consistency

The `build` job in `.github/workflows/python.yml` gated on
`needs.lint.result == 'success' && needs.test.result == 'success'` without
leading with `!cancelled()`, while every other needs-based job in the repository
(js.yml and python.yml siblings) states it. Cancellation should propagate through
the job graph the same way everywhere. Fixed.

### S8. Workflow-policy concurrency rule too strict for credential-less jobs — gap

`scripts/check-ci-workflows.mjs` required every non-cancellable job to use the
main-writer concurrency group. That is correct for jobs that retain checkout
credentials, but the new rerun workflow keeps no checkout credential
(`persist-credentials: false` everywhere) and only calls the API, so a
run-scoped non-cancellable group is the right shape for it. The rule now accepts
that shape for credential-less jobs. Implemented and tested in both directions.

### S9. `tests/fixtures/` not routed to the test scopes — gap

`scripts/ci-job-scopes.mjs` did not route the shared `tests/fixtures/` tree to the
js, python and rust test scopes, so a change under `tests/fixtures/` would not
re-run those suites. The Safari e2e scope does not consume root fixtures, and the
rust `test` job runs `rust/tests/safari_cookies.rs` via cargo test, so the fix
adds the routing to the js/python/rust test scopes only.

### S10. PR trigger types — documented deviation

hive-mind best practice (line 104) says to omit `opened` and `reopened` from the
pull-request trigger types. No repository in the family follows that line, and no
workflow uses `edited`. Removing `opened`/`reopened` would leave a pull request
opened directly (not via draft) with no checks at all. The trigger types are kept
as `opened, synchronize, reopened, ready_for_review`, and the deviation is
recorded in the PR body rather than followed.

### S11. CodeQL gate rejects re-ordered multi-flow dismissals — false positive

Pull-request run 49027474507 (`issue-218-ba4c40836e13` @ `5814d27`), found during
delivery rather than among the issue's `main` runs. The
`CodeQL (javascript-typescript)` job failed with two "Unresolved CodeQL finding"
warnings for `js/insufficient-password-hash` at `firefox-nss.js:100` and `:145` —
the documented NSS SHA-1 key derivation, already dismissed as false positives
(alerts #24 and #25). The gate did not honour the dismissals: GitHub re-orders the
data-flow paths when it ingests a run into an alert instance, so the dismissed
instance message lists the same thirteen flows in a different order than the SARIF
of the same merge commit (`82143d91`), and the gate's exact message-text match
rejected them. The fixture finding (alert #26, eight identical flows) matched only
because its order is irrelevant. The same defect would fail `main` whenever a push
triggers the JavaScript analysis. Fixed by comparing the flow lines as a sorted
multiset.

### S12. zizmor ref-version-mismatch: stale dtolnay pin — false positive

Pull-request run 49027474523, found during delivery. zizmor's
`ref-version-mismatch` audit failed all 13 `dtolnay/rust-toolchain` pins in five
workflows: the pins still pointed at `683b588` (toolchain 1.99.1) while the
comment claimed `# v1`, and the floating `v1` tag had moved to `d915a31d3cb6`
(toolchain 1.100.1). The pin is not wrong about what it installs — it is wrong
about which version it claims. Fixed by updating every pin to the commit `v1`
now points to, keeping the `# v1` comment, mirroring what Dependabot's
github-actions updater would do.
