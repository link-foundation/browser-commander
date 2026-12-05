# Investigation, requirement inventory and solution plan

Tracking: https://github.com/link-foundation/browser-commander/issues/198
Review: https://github.com/link-foundation/browser-commander/pull/199

## Scope and evidence

The complete issue body and every issue/PR conversation, inline comment and review
were downloaded before implementation. At intake there were no comments or required
sub-issues. The issue's prose requires investigating passing workflows as well as
failures, comparing the **complete trees** and every CI helper in four templates,
applying the linked best practices throughout this monorepo, and reporting defects
shared with those templates. This document and the plan track those requirements;
passing only the three red workflows would not satisfy them.

`main-runs.json` contains all 420 runs returned by the paginated API. The eleven
latest-per-workflow records are in `main-latest-runs.json`. Each has a full log and
paginated job metadata under `ci-logs/`. File names retain run IDs. `templates/`
contains recursive, untruncated tree responses, pinned commit metadata and complete
source archives for all four repositories; `template-file-comparison.csv` inventories
every file and `template-comparison.diff` compares matching CI implementations.
Large evidence files are immutable inputs, not production source.

## Timeline reconstructed from SHAs and timestamps

| Time (UTC) | Event | Meaning |
| --- | --- | --- |
| 2026-11-20 | Python 44687134125 passes at `5e8b249` | Older Python result; it cannot establish current Python correctness. |
| 2026-11-30 16:57:34 | Browser Parity 46467828039 starts at `e486fa5` | `chromium: an engine launch is explained by the catalogue` fails; GPC differs under the disabled engine field trial. |
| 2026-12-03 03:42:55 | Rust 47029755896 and Security 47029755910 start at `f3f8e02` | Both reject RUSTSEC-2026-0594 in cookie 0.16.2. These are the same dependency finding, not two independent vulnerabilities. |
| 2026-12-03 | PR 196 is included in `f3f8e02` | Updates SQLite/cookie direct dependencies and GPC limitations, preserves default WebDriver support, but leaves a PR-only audit exception and deliberately fails strict main/release audits. |
| 2026-12-03 | Release `670ca14` updates JS to 0.35.1 | Latest main at intake; older green workflow runs must not be attributed to this SHA. |
| 2026-12-04 19:39:33 | Issue 198 created | Requests complete investigation and one fully verified PR. |
| 2026-12-04 | PR 199 prepared at `99e315b` | Draft initially contains only evidence directory placeholder. |

## Requirements and implementation/verification mapping

| ID | Requirement | Implementation / verification |
| --- | --- | --- |
| R1 | Read all issue details, comments, reviews and required issues | Saved JSON for all three PR comment types and issue comments; refresh before finalization. No required child issues at intake. |
| R2 | Investigate every red and green workflow, including warnings and false passes | All eleven full logs plus job metadata; diagnoses below; current-SHA CI is the final authority. |
| R3 | Compare complete trees and every CI script in all four templates | Pinned archives, 1,856-file inventory, hashes, source diff and template-comparison.md. |
| R4 | Apply all applicable linked best practices across the codebase | Seventeen-principle mapping below; shared policies applied to all eleven workflows and all three planners. |
| R5 | Fix the Rust audit failure without removing existing features | Locked, all-feature proof of advisory applicability, then a second strict audit. Shell regression fails before/passes after; real Cargo metadata retained. |
| R6 | Verify Browser Parity on current code | Preserve PR 196's GPC fix, assertions and limitations; rerun the real-Chrome parity workflow on this PR. |
| R7 | Remove security false negatives | Gate every CodeQL SARIF run/result/diagnostic; fix unused zero-key fixture; reject unknown dependency-graph status; audit npm at low severity. |
| R8 | Remove warnings at their cause | Secretlint 14 built-in preset; supported action generations; raw verified artifact extraction avoids DEP0005; pin runner OS; replace internal deprecated click alias while preserving public compatibility. |
| R9 | Missing evidence must not silently pass | Failed Git diff schedules full tracked tree; missing/unparseable lychee reports fail; unresolved host errors remain incomplete verification. |
| R10 | Add minimal regression tests and default-off diagnostics | JS Node tests, mocked cargo/gh, temporary Git history, Python ZIP tests, CI_SCRIPTS_DEBUG/DEPENDENCY_GRAPH_DEBUG retained off by default. |
| R11 | Report shared upstream defects with reproducible cases/workarounds/code suggestions | Four template reports and follow-ups, preserved bodies and URLs; Fantoccini dependency report, CodeQL PBKDF2 dataflow report, and existing download-artifact issue 484. |
| R12 | Prepare releases, preserve history, update existing PR, no direct merge | JS patch changeset and Python/Rust changelog fragments; atomic commits only on prepared branch; final title/body and positive Fixes #198. |
| R13 | Verify latest main, clean tree, all latest-SHA CI and review findings | Final acceptance ledger records exact SHA, run timestamps/results, review status and clean git status. Still pending until recorded. |

## Root causes, alternatives and selected solutions

### RC1: version-only RustSec result is inapplicable to this compiled feature graph

Rust log lines 217-219 and Security's Cargo audit job show cookie 0.16.2 through
`fantoccini -> webdriver`. The advisory affects `PrivateJar` AES-GCM nonce reuse.
Official RustSec advisory source is preserved in `cookie-advisory.md`; the affected
module is conditional on cookie's `private` feature. `cargo-metadata-all-features.json`
proves cookie 0.16.2 has **no enabled features**, even with all Browser Commander
features/targets resolved. webdriver explicitly disables cookie default features.
Fantoccini 0.22.2 uses webdriver 0.54, which still declares cookie 0.16; simply
upgrading the top-level client does not remove the audit result. Registry manifests
and `cargo info` output are preserved.

Alternatives: remove WebDriver from defaults (breaks existing support); blanket
ignore (hides future feature changes); vendor/fork webdriver (large maintenance
burden); wait for upstream (leaves main blocked); validate exact applicability.
Selected: audit the complete lock with warnings denied first. Only the exact sole
known cookie/version finding can enter the proof path. Resolve `--locked
--all-features`, require exactly the audited crates.io package and resolution node,
reject private/secure/unknown features and invalid metadata, then rerun the full
strict audit with only this proven-inapplicable advisory excluded. A new advisory,
warning, changed package, failing resolver or audit process still fails. Main,
PR and release use the same path. No code is compiled by the proof.

The shell regression succeeds against the new script and fails against the original
script (`regression-before.log`); it also proves unrelated advisories, warnings,
process failures, unsafe features and second-audit failures remain fatal.

### RC2: stale parity failure and intentional deprecation noise

Parity log 2843-2898 identifies the catalogue assertion; PR 196 already added the
missing GPC explanation before this branch was created. Removing the assertion or
allowing arbitrary parity differences would hide real regressions, so current-SHA
real-Chrome CI must verify the inherited fix. Multiple `noAutoScroll` debug warnings
come from internal click/fill adapters using the public deprecated alias, not from
engine instability. Replace internal calls with `scroll` values; keep the explicit
legacy regression and public alias so compatibility is preserved.

### RC3: green secret scan omitted ignored evidence and used a deprecated preset

Quality log line 328 reports the deprecated 13.x standalone preset. The old glob
honors .gitignore and misses force-added evidence, including compressed source
archives. Secretlint 14 embeds the recommended preset. Reuse the JS template's
tracked-file and bounded gzip/tar scanner, including metadata/member names. Batch
complete members into bounded inputs rather than launching a process per small
file; retain aggregate size, depth and entry limits, fail malformed formats.
Verify planted ignored plaintext and compressed secrets with the actual scanner.

### RC4: npm severity threshold concealed three moderate findings

`npm-audit-before.json` records vulnerable @eslint/config-array, eslint and minimatch
resolutions (GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4). An audit at high severity
reported success for those moderate findings. `npm audit fix --ignore-scripts`
updates the lock without changing package versions by hand. Audit at low severity
throughout the repository, including existing consumer checks. Keep release
preflight and consumer audits rather than relying solely on this lock.

### RC5: CodeQL upload success was mistaken for a clean analysis

At intake the code-scanning API had one open result (#80), an unused zero key in the
missing-source password fixture. Analyzer/upload success does not fail a job on
findings. Reuse the Rust template SARIF gate: validate every file/run/invocation,
fail all unresolved severities and extraction/configuration warnings, reject
missing or malformed evidence. Replace the artificial zero key with the existing
random-byte fixture helper; honor only exact, documented reviewer false-positive
dismissals as detailed below. Keep full scans (disable diff-informed query filtering)
and disable immutable TRAP caching to avoid duplicate cache warnings on retries.
Preserve SARIF artifacts for review even when the gate fails.

### RC6: all dependency-graph API errors were treated as disabled settings

The old job suppressed error response bodies and skipped review on any failure.
Initial direct API evidence was 403 for compare, 404 for SBOM. These were insufficient
to establish the setting: a permission failure can look the same. The shared
classifier retries 429/5xx/network errors, distinguishes explicit disabled-setting
messages from unknown, and fails unknown after retries on all events. Only an
explicit prerequisite failure can skip review on PRs; main/schedules/manual runs
require it and explain the administrator action. Never label an unknown as enabled.
Template-specific versions of this defect are reported upstream.

The official REST documentation explicitly says enabling vulnerability alerts
also enables the dependency graph. With repository administration permission,
`PUT /repos/link-foundation/browser-commander/vulnerability-alerts` returned 204
at 2026-12-04 20:09:46 UTC. The identical dependency comparison now returns 200
and an empty result, proving the prerequisite is repaired rather than silently
skipped. Responses are retained in `enable-dependency-graph-response.txt` and
`dependency-graph-after-enable.txt`. Documentation:
https://docs.github.com/en/rest/repos/repos#enable-vulnerability-alerts

### RC7: incomplete push range and swallowed Git failure

JS and Python helpers compared HEAD^ to HEAD and returned an empty string after a
failed Git command. Their outer fallback could never run. One push with source in
its first commit and docs in its last omitted checks. The shared NUL-safe planner
uses the event range, widens to the last successful ancestor for that workflow,
uses a PR merge base and falls back to the full tracked tree on unavailable history.
All three languages use it; Cargo.lock, JS lockfile and shared script changes count.
Default-off diagnostics print the chosen base/head and fallback evidence. JSON stays
on stdout while debug output uses stderr, including the Python adapter.

### RC8: check concurrency could cancel main and full review runs

Every job used workflow/ref + cancel=true. This could interrupt main validation and
a ready/manual full check. All eleven workflows now cancel only PR synchronize
checks; synchronize groups use PR ref, pushes use SHA, full/manual/review runs use
run ID. Writers retain the shared noncanceling main lock. The cancellation-status
parser recognizes only the exact policy expression and event, failing closed for
arbitrary expressions. All PR workflows also run on ready_for_review. Existing
opened/reopened coverage is preserved; no heavy coverage is removed from current
commit validation merely to implement the template's optional event-tier optimization.

### RC9: manual dispatch and mutable infrastructure

Every required bump_type input lacked a default, so API dispatch without a value
failed before any validation. Set patch defaults in all three language workflows.
Replace moving macOS/Windows labels with supported macos-15/windows-2025 (official
runner image inventory preserved). Update official action generations consistently.

### RC10: release artifact downloader uses a deprecated Buffer constructor

The upstream download-artifact v8 issue is already reported at
https://github.com/actions/download-artifact/issues/484 (saved JSON). Use the Rust
template's skip-decompress transport with digest-mismatch=error and
NODE_OPTIONS=--throw-deprecation, then stream safe ZIP extraction in Python. Reject
traversal, drive paths, symlinks, special files and collisions before writing.
Regression tests use tiny ZIPs and no publish operation.

### RC11: link-check fallback invented success without verification

A missing report or zero parseable error URLs passed even after lychee failed;
repeated 429/5xx/timeouts also set all_archived=true. Missing/malformed evidence
must fail, and exhausted host errors must explicitly report incomplete verification.
Recovered links are notices, not warnings. Keep checkout-aware unmerged-document
resolution and real archive suggestions; don't call an unavailable host a broken URL.

## Best-practice mapping

| Principle | Repository decision |
| --- | --- |
| 1 Relevant changes | Shared full-event/last-green planner; every language receives shared inputs; preserve full current-commit tests and add ready_for_review. |
| 2 File limits | Existing tracked-source 1500-line gate and hooks preserved; generated inventories/logs are evidence, not source. |
| 3 Formatting | ESLint/Prettier, Ruff and rustfmt remain blocking; run applicable hooks manually in this environment. |
| 4 Static analysis | Existing lint/mypy/clippy plus strict SARIF result gate; no broad finding allow list. |
| 5 Fast failure | Existing lint-before-test/build dependencies, bounded step budgets and job timeouts preserved. |
| 6 Changesets | Add per-language fragments; prohibit manual package version edits. |
| 7 Actual merge | Existing fresh-merge simulation retained in lint and matrix jobs. |
| 8 Hooks | Keep .pre-commit-config.yaml; disclose missing executable and manual equivalents with CI Rust validation. |
| 9 Release automation | Existing OIDC and token preflight, registry polling, publish retry, GitHub release repair and metadata-only commits retained; raw artifact extraction hardened. |
| 10 Concurrency | All checks use event-sensitive groups/cancellation; main writers keep one shared noncanceling group. |
| 11 Secrets | Git inventory includes ignored tracked paths; compressed evidence scanned with finite budgets. |
| 12 Documentation | Required docs, generated matrices, three API doc builds and link checks preserved; missing link evidence fails. |
| 13 Containers | No container image is built/published by this repository. Do not copy template application Docker/Pages/desktop release jobs for packages we do not ship. |
| 14 Workflow lint | Existing actionlint (with shellcheck), zizmor and repository policy gates preserved; update their regression coverage for new policy. |
| 15 Dependency tree | npm/cargo/pip audits retained, npm threshold tightened, feature proof conservative; optional/default features preserved. |
| 16 Publish before build | Existing per-registry credential probes remain before release builds; PR report mode and main strict mode retained. |
| 17 Changed world | Bounded retry and explicit unknown state for APIs; strict evidence gates; save complete logs and exact commit IDs rather than relying on stale green checks. |

## Verification still required

See PLAN.md and the final acceptance ledger. Local focused results do not replace
current-SHA hosted Rust, browser, OS matrix, docs and security checks. The container's
2.92 GiB limit cannot compile chromiumoxide_cdp reliably; full Rust compilation and
Clippy run on CI. Do not mark this objective complete until those checks and review
findings are resolved.


### Additional full-tree applicability findings

The four templates include Dependabot configuration while this repository had
none. `.github/dependabot.yml` now schedules weekly GitHub Actions, npm, pip and
Cargo updates in their actual monorepo directories. It does not enable automatic
merges. Historical logs' navigation cancellation, failed-click and public legacy
alias warnings are deliberate negative-test assertions; their safety diagnostics
and compatibility tests remain. Production internal adapters no longer generate
the deprecated alias warning.

External primary sources were read through GitHub APIs, package registries and
Playwright after the web-search service returned internal errors. GitHub's REST
documentation states: “Enables dependency alerts and the dependency graph for a
repository.” No browser location access was requested. Nonessential response
routing headers were omitted from the saved API responses.

## Local verification and hook handling

The development environment initially lacked pre-commit. Installing the Python
development tools made it available, so the complete hook suite was run manually.
All gates pass with only `rust-clippy` skipped, as explicitly documented by this
repository's configuration. Full Rust compilation exceeds the supplied 2.92 GiB
budget and is reserved for the existing CI runners. No `--no-verify` was used.
The initial whitespace hooks attempted to rewrite generated protocol output,
byte-exact trace fixtures and an immutable historical experiment transcript.
Those changes were reverted and narrowly excluded from the applicable whitespace
hook; all language lint, format, test and security checks still apply.

`final-focused-validation.log`: 106 JavaScript regressions pass.
`policy-regression.log`: 45 policy/hook checks pass.
`python-focused.log`: 9 extraction regressions pass.
`full-secrets-scan.log`: the 2,086 files tracked at that earlier point passed.
The new template archives were not yet staged and were not covered by that run;
the final staged-inventory scan is required and reported separately below.
`npm-audit-after.json`: zero vulnerabilities at the low threshold.
`cookie-feature-proof.log`: the real locked all-feature graph passes the exact
applicability validator. `pre-commit-final.log`: every applicable hook passes.

Self-review caught Windows portability in the new test harness before finalizing:
file URLs must use `fileURLToPath`, and Windows cannot create newline-containing
filenames. The Windows test exercises a space-containing filename while Unix
retains the newline regression. All four affected test files pass through the
actual repository runner with its CI isolation/deprecation policy (28 checks),
and every applicable hook passes again. Production behavior is unchanged by
this harness correction. Full OS-matrix CI verifies the Windows branch.


### RC12: npm 12 changed packed-package JSON metadata

The real packed-consumer audit failed before installation with `TypeError` because
three experiment readers assumed `npm pack --json` always returned an array.
The installed npm 12.2.3 returns a package-name map; npm's official 12.0.0 release
notes explicitly document that breaking change (`npm-12-release-notes.md`). The
JavaScript template already normalizes both formats in
`scripts/check-npm-tarball-size.mjs`; its approach informed the shared local
`scripts/npm-pack-result.mjs` reader. All three readers now accept either format,
require exactly one safe tarball filename, and reject malformed input. A focused
regression covers both versions and invalid inputs. The real consumer audit now
resolves command-stream 3.0.1 and reports zero vulnerabilities at the low threshold
(`npm-consumer-before.log`, `npm-consumer-after.log`). This is a documented npm API
change, not an npm defect requiring an upstream report.

The repository-wide final audit also found the historical packed-consumer check
still used the high threshold. It now matches the low threshold in both security
and release workflows; an automated check covers all three entry points.

### Conservative recovery when successful-run evidence is unavailable

The last-green optimization cannot safely fall back to only the event's push
range: a prior failed run may have left earlier source changes unvalidated.
`getChangedFiles` now inventories the entire tracked tree if the GitHub lookup
fails or has no successful ancestor. Regression tests simulate both API failure
and an empty successful-run list and verify the earlier source file is included.
The default-off diagnostic explains this widening when CI_SCRIPTS_DEBUG=1.

Final focused verification: 106 JavaScript checks through the repository's actual
runner, 45 workflow/hook checks and 9 Python extraction checks pass. The final
source-change hook run passes every applicable gate (`completion-hooks.log`).


## Independent real-audit and workflow lint verification

A checksum-verified official prebuilt cargo-audit 0.22.2 avoids compiling the tool
in this container. Against advisory database `8dd68b7c17215d78c6e099d5b13e1443128276df`
(1,597 advisories; 413 locked packages), the original main script exits 1 and the
changed script exits 0. The latter resolves all features, proves cookie's empty
feature set, and completes the second strict audit. Full before/after logs and
official release digest evidence are retained. The API reports this exact advisory
only; no additional finding is silently excluded.

Official prebuilt actionlint 1.7.12 passes all executable workflows, including with
ShellCheck 0.11.0 on PATH. The changed shell scripts also pass ShellCheck. The only
false positive was an existing JavaScript template literal inside a single-quoted
`node -e` program; replacing it with equivalent string concatenation removes the
shell-linter ambiguity. The real packed-consumer audit still passes afterward.
CI's Docker action additionally supplies pyflakes; no local result is presented
as proof that all hosted workflow jobs have run.

## Hosted scheduling observations

At 20:36 UTC, the latest commit's 37 check runs were queued. Queried job records
had no runner assignment and no steps. Actions is enabled, all actions are allowed,
and no deployment approval is pending. GitHub's public service status reported
Actions operational. Organization runner administration is unavailable to this
credential (403, missing admin:org scope); that response does not establish a
billing, capacity or permission root cause. The shared REST quota was exhausted
until 20:41:11 UTC; GraphQL check monitoring remained available.

The JavaScript template's runner-recovery implementation was reviewed again with
its recent actual log. It retries only completed runs with failures fully explained
by never-acquired jobs and refuses real code failures. It cannot safely recover a
still-queued job. Do not cancel or classify queued work as a passing verification.
`collect-pr-validation.py` preserves every related PR run and all available full
logs, plus failed-job annotations, when the API quota is available.


### Final staged-inventory scan: synthetic upstream private-key fixture

The first scan after staging all evidence correctly found a pattern inside the
C++ template archive: `dev/log/issues/30/pulls/31/raw/npm-major-probe.log`, line 51.
It is JSON output from `scripts/test_secretlint.mjs`, whose lines 15–16 construct
`MI` plus exactly 118 repeated `a` characters between PEM markers. This cannot be
a usable ASN.1 private key and is deliberately synthetic. The earlier 2,086-file
run happened before the new archives were staged; treating it as coverage of
those archives was incorrect. The final gate caught the gap before committing.

Use the scanner's documented per-rule `allows` option with an anchored match for
only that exact JSON-escaped impossible key. No evidence path, archive, entire
rule or message category is excluded. The real scanner regression fails before
this configuration and passes afterward; it also proves a one-byte different key
pattern inside compressed evidence remains fatal. The pinned source archive and
log bytes remain unchanged. Documentation and before/after logs are preserved.


## Current-commit CodeQL review state (20:46–20:57 UTC)

The first stricter gate rejected all raw SARIF results, including the owner's
existing false-positive reviews. Python job 145341858498 lines 1987–1991 reports
four fixed-format NSS/test findings. Rust job 145341858517 lines 1461–1483 reports
22 results; JavaScript job 145341859044 lines 3226–3230 reports four. The repository
API independently identifies 29 as previously reviewed false positives and one
new open finding (81). The linked dismissals explain deterministic fixtures,
Chromium's public legacy OSCrypt parameters and read-only NSS compatibility.
Changing their algorithms would remove existing migration behavior.

The gate now uses GitHub's processed, paginated alert state for the exact analyzed
ref and merge SHA. It accepts only documented reviewer dismissals for false
positives/used-in-tests whose tool version, category, rule, full message and full
primary location all match. Each accepted result prints its review URL. Stale
commits, another ref/category, accepted risks, unknown API responses, malformed
SARIF, in-source suppressions alone and analysis warnings remain fatal. Analyze
explicitly waits for processing before this lookup. No rule/path-wide acceptance
list or crypto behavior change is introduced. A regression fails before the
change and passes afterward, including 15 near-match rejections and a diagnostic
that remains fatal despite an otherwise valid review.

Alert 81 demonstrates why the exact-state rule matters: deriving an unused test
key from the fixed string "pw" merely moved the original finding. That fixture
now uses the existing random_bytes(16) helper, already used in the same suite.
The next hosted analysis must establish that alert 81 is fixed; a local test is
not claimed as proof of CodeQL query results.

The Secrets Scan job 145341859663 lines 188–196 independently confirms the same
synthetic C++ fixture already caught by the final staged local scan. Its exact
fixture allowance and one-byte near-match regression are included in this next
commit. Workflow lint and the new reviewed-result policy checks pass locally;
full hosted validation is still required on the next SHA.


## Rename inventory and safe filename logging (21:03–21:12 UTC)

A real temporary-Git regression found that default rename detection reports only
the destination when a source file moves to an excluded docs path. That hides
the source deletion and can skip every language matrix. The shared planner now
uses `--no-renames` with its existing NUL delimiters, and the push and PR cases
verify both paths. The test fails before the fix and passes afterward
(`rename-inventory-before.log`, `rename-inventory-after.log`). The three language
wrappers all consume this shared inventory. Python's filename logs now use JSON
quoting, matching JavaScript, so a filename containing a newline cannot inject
a workflow command (`python-path-logging-before.log`, `python-path-logging-after.log`).

All four pinned templates were rechecked: JavaScript, Python and Rust already
disable rename detection; C++ omits that option in all three diff paths. The
reusable C++ probe confirms `cpp-changed=false` before and `true` after the Git
option correction. This reproduction, workaround, NUL-delimiter recommendation
and logging recommendation were added to
[C++ template issue 53](https://github.com/link-foundation/cpp-ai-driven-development-pipeline-template/issues/53#issuecomment-7424293558).

The actual Rust CodeQL trace also demonstrates that a PBKDF2 output buffer is
reported as a hardcoded zero key after a full-buffer overwrite. The complete
reproduction, precise query/version, safe workaround and suggested dataflow-model
fix are reported in [CodeQL issue 23368](https://github.com/github/codeql/issues/23368).
The shared reviewed-result gate gap is documented in the
[Rust template follow-up](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/299#issuecomment-7424125855).

GitHub's combined PR diff endpoint now returns HTTP 406 because the required
archived evidence brings the PR over its 300-file limit. The paginated files API
remains complete. All 59 source/config/test blob SHAs in that response matched
the local reviewed commit; `pr-diff-review.txt` records the fallback and
`pr-files-validation.json` preserves the API response. Downloaded evidence stays
byte-for-byte intact. Hosted results remain pending until checked on the final SHA.

Final source checks after the rename/logging additions: 108 focused JavaScript
regressions and 62 Python CI-helper tests pass. The original 45 workflow/hook
checks remain passing. No local full Rust build was repeated.

The refreshed PR review endpoints show one GitHub Advanced Security inline review
at https://github.com/link-foundation/browser-commander/pull/199#discussion_r4805776170
for alert 81 on the earlier 1da7179 commit. Commit 5ca0b3b already replaces that
unused fixed-password fixture with random bytes. The finding's hosted resolution
and final thread response remain required before acceptance.

The final source correction is 44cb9b038ea35825fce76b16b45eafcfb0cedc79.
The complete staged scanner passes 2,568 tracked regular files and every applicable
manual hook passes (`rename-logging-hooks.log`). The PR is ready for review, main
is an ancestor, and the working tree was clean immediately after that push.
Final current-head CI and review acceptance will be linked in the PR body and
conversation, avoiding an endless cycle of evidence-only commits invalidating
the very CI result they record. Runtime final-head snapshots and logs are stored
locally in the ignored `sessions/final-validation/` subdirectory of this evidence
folder; the committed investigation and earlier complete run archives remain
available on GitHub. Hosted run links provide permanent access to final logs.


## ZIP original-name validation and Windows fixture correction (22:14–22:20 UTC)

The final all-branch log collection uncovered Python run 47416565026 at
`ec438f6`, created 20:14:35 UTC. Its Windows Python 3.13 job failed at
20:59:23 UTC: `test_rejects_unsafe_paths_before_writing[back\\slash]` did not
raise (full log lines 4379–4400; summary line 4627). Linux and macOS passed.
That failure was collected after the source closeout rather than assumed to be
superseded by unrelated changes. The final acceptance remains pending.

Two linked causes were reproduced. `ZipFile.writestr(str, ...)` constructs
`ZipInfo`, which normalizes Windows separators before writing the test fixture.
The reader also constructs `ZipInfo`: `filename` normalizes separators and
truncates NULs, while `orig_filename` preserves the archive entry verbatim.
Validating `filename` therefore allowed the normalized variants through the
new adapter even when the fixture was written verbatim. This is documented
implementation behavior in the pinned CPython 3.13.17 source, not a CPython bug;
`cpython-zipinfo-original-name.json` preserves the primary-source URL, blob SHA
and constructor excerpt. No unsupported upstream bug report is appropriate.

The fixture now supplies a `ZipInfo` whose filename is assigned verbatim, and
asserts that the original entry survives a round trip. The shared extractor
validates `orig_filename` before planning any writes. Existing unsafe-path cases
run on every OS; an added NUL case and a narrow simulation of Windows reader
normalization fail before the production change (two failures in
`zip-original-name-before.log`) and pass afterward. All 64 Python CI-helper
checks pass in `zip-original-name-after.log`. The single shared adapter serves
all raw Python artifact extraction call sites. Valid artifact behavior and the
other traversal, collision and special-member checks remain covered.

The previous head `0212090` passed all four CodeQL jobs, their exact-review
SARIF gates and GitHub's aggregate check. Rust analysis 2320962685 examined
merge `028abe98b5439faa051dcd39be31c4ef745834b7` without errors or warnings;
alert 81 is fixed and its review thread was resolved after the hosted proof:
https://github.com/link-foundation/browser-commander/pull/199#discussion_r4806596685.
The ZIP correction requires another latest-head CI and review verification;
these earlier successes are historical evidence rather than final acceptance.


### Assert the intentional Python profile warning

The same historical run shows one uncaptured `UserWarning` in all four Python
matrix jobs (log lines 2439–2443, 3407–3411, 4396–4400 and 5411–5415).
`test_profile_settings_merge_and_named_override` deliberately configures Chrome's
protected `browser.show_home_button` preference, but did not assert the safety
warning. The production warning is correct and remains enabled. The test now
uses `pytest.warns` with its exact preference name rather than hiding warnings
globally. Running the test with `-W error` fails before this change
(`python-expected-warning-before.log`); the complete launch-helper test module
passes afterward with that same strict warning policy
(`python-expected-warning-after.log`). This verifies that the warning is emitted
and prevents this intentional case from appearing as unresolved CI noise.


### Isolate Git fixtures from inherited Windows line-ending conversion

A final broad raw-log scan found an additional non-annotation warning in the
successful Windows JavaScript job at head `a78ab96`: Git warned that LF in
`source.js` would become CRLF (`windows-js-line-ending-warning-a78ab96.log`,
line 2411). The temporary Git repositories inherited the Windows runner's
`core.autocrlf=true`; their synthetic source bytes are intended to remain exact.
Both change-planner fixture helpers now pass `-c core.autocrlf=false` to their
Git commands. The rename regression explicitly inherits conversion plus
`core.safecrlf=true`, turning the same warning into a reproducible fatal error
before the fix (`git-line-endings-before.log`). All three planner checks pass
with those strict inherited settings afterward (`git-line-endings-after.log`).
This is scoped to temporary fixture commands and does not change contributors'
Git configuration or suppress an emitted diagnostic.

### Preserve the intentional early execution-budget monitor

The final Windows Rust job at head `a78ab96` had a cold Cargo cache: the prior
head restored the same key, but it was absent in this run. Compilation accurately
triggered the existing 70-percent budget annotation at 337 seconds, then passed
in 357 seconds of its 480-second budget. The separate test suite passed in 72
seconds and the 1.17 GB cache was saved. The cache API confirms replacement but
does not establish why GitHub removed the earlier entry; eviction is only a
plausible explanation. This annotation is the documented, regression-tested
monitoring feature in `docs/CI-TIMEOUT-BUDGETS.md`, not a compiler warning or an
ignored failure. Keep the early warning and hard deadline: suppressing it or
increasing the budget would remove useful existing behavior. Raw logs and the
cache snapshot are preserved in `sessions/final-validation/`.


## Final nested-project audit inventory (2026-12-05 00:58–01:16 UTC)

The push after merging main's 0.35.2 release reported nine open default-branch
Dependabot alerts. The paginated alert inventory in
`nested-audits/default-branch-alerts.json` distinguishes the already addressed
root minimatch findings and proven-inapplicable cookie finding from six Vite
advisories in `js/examples/react-test-app/package-lock.json`. A root `npm audit`
never traverses independent nested projects. The old green npm job therefore
proved only the main package, even at its newly corrected low threshold.

The same complete tracked manifest/lock inventory found two runnable Rust
harnesses outside `rust/`. Their locks had not been refreshed with their
manifests. The Playwright harness still resolved command-stream 1.1.1 and Tokio
1.53.1 despite manifest minimums of 1.3.0 and 1.53.2; its strict audit failed on
unmaintained chrono (RUSTSEC-2026-0543), unsound rustix (RUSTSEC-2026-0486), unsound
Tokio (RUSTSEC-2026-0386), and yanked pin-project-lite 0.2.17. The trace harness
also contained Tokio/pin-project-lite warnings and the genuine url 2.5.8
RUSTSEC-2026-0592 advisory: nested blob origins recursively consume stack frames.
No stack-stressing execution is needed: the official advisory and exact locked
package audit establish applicability, and url 2.5.9 is patched.

Shared helpers now enumerate Git-tracked lock paths with NUL delimiters, include
all active standalone projects, require regular paired manifests, continue
checking every project after a failure, and propagate any nonzero audit result.
Frozen logs/template snapshots and the exact manifestless issue-128 warning
regression input remain immutable evidence. The core Cargo lock retains the
same locked all-feature cookie proof; other locks receive unmodified strict
`--deny warnings` audits. Security and release preflight call these same helpers.
Weekly Dependabot covers each active project, including the private fixture.

The reusable cookie-equivalence Rust experiment had a manifest but no committed
lock and told users to copy the main lock. It now has its own audited lock and
uses `cargo run --locked --offline`, so every runnable tracked Rust manifest is
covered. Final inventory: two npm locks, four Cargo locks, and the Python package
with every declared extra; packed-consumer audits remain required separately.
No browser engines or optional package features are removed.

The React manifest minimum is the first patched Vite 8.3.3; its refreshed
semver-compatible lock resolves 8.4.1. Harness locks refresh within existing
manifest constraints. The Playwright diff is larger because correcting the
already-stale command-stream selection brings the current compatible 1.14.0
dependency graph, also used by the main crate; no new manifest capability is
introduced. Locked Cargo metadata resolves each harness without a source build.

`reproduce-locked-project-audits.py` runs the new regression against the exact
former root-only commands (both fail) and shared helpers (both pass). It also
checks filenames with spaces/newlines, evidence isolation, missing manifests,
propagation of nested failures, and retention of the core applicability proof.
Real before/after npm and cargo-audit JSON/logs, refreshed lock commands, compact
locked resolution graphs, and all six authenticated GitHub advisory responses
are under `nested-audits/`; RustSec primary descriptions are copied at the exact
recorded advisory database commit. All nested audits pass with zero findings
or warnings after these changes. The main cookie proof still rejects every
unproven or unrelated finding.

The complete pinned templates already contain useful solutions for this gap:
JavaScript audits an explicit matrix of nested projects; Rust inventories tracked
locks. The shared implementation adapts those existing components. This local
omission is not another defect in those templates, and published advisories
already have upstream reports and patched releases. No duplicate issue is
opened for them. The full template applicability inventory is updated accordingly.
Web search/open returned an internal tool error and a browser project-advisory
lookup returned 404; authenticated GitHub global advisory APIs succeeded and
provide the archived primary-source evidence. The browser was closed.

Latest-head acceptance remains pending: the pre-fix d3bf5b3 run also exposed
Windows test scheduling and Firefox cold-start failures, which are being
investigated independently rather than treating this audit correction as their fix.


## Windows diagnostics scheduling and cold Firefox evidence (01:10–01:21 UTC)

Head d3bf5b3's Python run 47458154068 fails only on Windows (job 145479945426):
`test_bad_executable_preserves_stderr_and_cleanup` expected `early_exit`, but the
one-second endpoint deadline elapsed while the Python executable was still
starting (`windows-python-d3bf5b3.log`, lines 774–791 and 1017–1021). All other
1,409 tests passed. This is a timing assumption in the unit fixture, not evidence
that the production timeout classification is wrong. A finite 1.1-second child
startup delay reproduces the same failure on Linux. The unit test now injects an
already observed failed process, retaining real endpoint failure classification,
stderr bounds/redaction, cause and actual temporary-profile removal assertions.
A separate check proves timeouts remain classified as timeouts after cleanup
terminates a process. All 61 diagnostics, real-browser helper and subprocess
unit tests pass with warnings treated as errors. No production deadline changes.

The Rust persistent-profile job 145476738887 in run 47458154048 failed its first
Firefox temporary-profile launch: geckodriver became ready, Marionette listened
21.635 seconds later, and the existing 30-second session deadline expired
(`rust-firefox-d3bf5b3.log`, lines 769–790). The remaining four tests passed,
including Firefox opt-out and persistent-cookie restarts in that same job
(lines 794–819). The bounded failure and cleanup worked. Those logs establish
cold-session timeout exhaustion but do not identify the precise awaited phase
or explain runner slowness; attributing it to a Firefox defect, Snap or resource
contention would exceed the evidence.

The existing bounded stderr tail is retained. A narrowly named, default-off
`browser_commander::webdriver_startup` tracing target now reports driver readiness,
new-session negotiation, initial navigation and completion with elapsed time.
The timeout diagnostic includes its last phase. Only the affected CI job enables
this target, without enabling WebDriver wire output or paths. No deadline is
raised and no failure is retried or ignored. Latest-head CI must verify this
instrumented path; another occurrence will carry the missing phase evidence.
The complete original failed-job logs, reproducible Windows-equivalent probe,
and focused passing checks are in `launch-diagnostics/`.

## Final warning review after a8f510f

The broader log scan includes every `npm warn`, rather than only deprecations.
It found one npm rebuild policy warning in job 145486036261, line 211, and an
unasserted JavaScript protected-profile warning in job 145489122076, line 483.
Both jobs passed, so check conclusions alone would conceal these omissions.

The packed recording consumer already allows node-pty's required native build,
but omitted a decision for optional better-sqlite3. npm 11.19.1's rebuild command
walks the complete installed tree after the selected rebuild, including scripts
that would have run; the unreviewed SQLite package therefore warns even though
only the PTY is rebuilt. The consumer now explicitly denies SQLite scripts,
preserving its ignored install and the required PTY build. An existing-platform
Node test exercises the actual npm CLI with two tiny non-native package fixtures:
it runs the allowed PTY marker, blocks the SQLite marker, and rejects warnings.
The original policy fails and the corrected policy passes. npm 12's trusted
registry identity checks are preserved in the fixture's lock URLs and dependency
edges; no broad allow flag, network download or native compilation is needed.
The original npm 11 source and npm 12 resolver are retained as primary evidence.
The test runs on Unix, where the Bash consumer is supported.

The JavaScript deep-merge test intentionally sets browser.show_home_button.
Its expected public safety warning was not asserted, and Node emitted it later
among unrelated test names. A scoped test mock now asserts the exact warning
message and code, including its single occurrence. Production warning behavior
is retained. A strict warning-event preload reproduces the original failure;
the corrected test and its complete 20-test module pass.

Dependency Review also emitted five OpenSSF health warnings (job 145486036358,
lines 423–427): allocator-api2 2.6, counter 2.9, maplit 2.3, r-efi 2.8 and
streaming-iterator 2.3. The action enables Scorecard by default and warns below
its default threshold of 3; its pinned README and sources document that these
are informational project-health scores, separate from vulnerability severity.
Every exact version is already present in main's core Cargo.lock; the refreshed
harness makes those existing dependencies appear in this PR's comparison.
`scorecard-review.json` records that version equality and each score. These are
accurate monitoring signals, not malformed reports or ignored vulnerabilities.
Their threshold and warnings remain enabled; zero known advisories does not
remove the independent project-health concern. No dependency feature is removed
and no security gate is weakened to hide them. They are explicitly retained in
final diagnostic review alongside the documented execution-budget monitor.
There is no reproducible component defect to justify a new upstream bug report
for an accurate health score. Earlier upstream reports cover actual shared bugs.

`warning-cleanup/` preserves all three original job logs, exact primary-source
versions, before/after regressions and focused verification. Web search returned
an internal error; the official action README was opened in Playwright and the
browser closed, then authenticated GitHub APIs supplied the pinned source files.
Current-head acceptance still requires all CI and review evidence after the
warning corrections are pushed.
