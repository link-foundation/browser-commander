## Problem and changes

The latest main runs had two failures from the same cookie advisory and a stale browser-parity failure. Several passing checks also omitted evidence: npm ignored moderate advisories, CodeQL uploaded findings without rejecting them, dependency review skipped arbitrary API errors, and change detection could omit earlier push commits or turn Git failures into empty changes.

This PR applies the investigation across all 11 workflows and all three implementations:

- Prove the cookie advisory's affected `PrivateJar` is absent from the locked, all-feature dependency graph before excluding that exact finding; retain every browser feature and reject all other advisories and warnings.
- Require complete SARIF results and diagnostics, repair the CodeQL fixture, distinguish disabled dependency graphs from API failures, and audit npm at low severity. The repository dependency graph was enabled through GitHub's documented API; comparison now returns HTTP 200.
- Scan every tracked plaintext/compressed evidence file, use Secretlint's supported preset, extract verified raw Python artifacts safely, and replace internal deprecated click/fill options while preserving their public compatibility.
- Share a NUL-safe, complete push/PR change inventory with last-green recovery and a full-tree fallback when that evidence is unavailable. Accept both npm 11 and npm 12 packed-package metadata in every consumer reader. Preserve main, manual and review checks; cancel only superseded PR synchronize jobs. Pin runner versions, update action generations and add scheduled dependency updates.
- Fail incomplete link verification with an accurate diagnostic, preserve generated/byte-exact fixtures in whitespace hooks, and prepare patch releases through the existing changeset/changelog mechanisms.

## Reproduction and verification

1. Main Rust run 47029755896 and Security run 47029755910 reject RUSTSEC-2026-0594 although cookie 0.16.2 has no enabled features. The mocked audit regression fails against the original script and passes with this change; real locked Cargo metadata independently verifies applicability.
2. A push whose first commit changes source and last commit changes docs omitted checks; an unavailable Git base could report no changes. Temporary-Git regressions cover the complete range, last-green recovery, missing history and filenames containing newlines.
3. Synthetic ignored plaintext and compressed credentials passed the former scan. The actual pinned scanner regression now rejects both. Missing/malformed SARIF, all severities, ambiguous GitHub errors and unsafe ZIP paths/collisions also have focused regression coverage.

Local validation: 106 focused JavaScript checks, 45 workflow/hook checks, 9 Python extraction checks, npm audit (zero findings), real all-feature Cargo metadata, and the complete tracked-file secret scan. All applicable pre-commit gates were run manually after installing their tooling. `SKIP=rust-clippy` follows the configuration's documented escape hatch: the full compiler exceeds this 2.92 GiB container's budget, so Clippy and Rust tests require the existing hosted CI jobs. No commit hook was bypassed with `--no-verify`. CI results and review disposition are recorded with exact SHAs in the acceptance ledger before completion.

## Investigation and upstream reports

[Requirements, timeline, root causes, alternatives and 17-principle mapping](https://github.com/link-foundation/browser-commander/blob/issue-198-267c57281fb5/dev/log/issues/198/pulls/199/analysis.md). The same directory preserves all 11 workflow logs, run/job metadata, all four complete pinned template archives, the 1,856-file comparison inventory, primary-source research and regression logs. [Full template applicability review](https://github.com/link-foundation/browser-commander/blob/issue-198-267c57281fb5/dev/log/issues/198/pulls/199/template-comparison.md).

Shared defects reported with reproductions, workarounds and code suggestions: [JavaScript template #348](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/issues/348), [Rust template #299](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/299), [Python template #189](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/issues/189), [C++ template #53](https://github.com/link-foundation/cpp-ai-driven-development-pipeline-template/issues/53), and [Fantoccini #334](https://github.com/jonhoo/fantoccini/issues/334). These external reports are additional evidence; this PR implements the applicable local corrections.

Fixes #198
