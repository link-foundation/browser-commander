# Issue 198 / PR 199 work plan

Objective: implement and verify every issue requirement in this PR; keep it unmerged.

1. [complete] Read complete issue and all PR comment/review types; preserve run IDs, timestamps, SHAs, logs and annotations, including passing workflows. Inventory all requirements and reconstruct the timeline.
2. [complete] Enumerate complete trees at pinned revisions of all four named templates; compare every workflow and CI helper, consult the linked CI/CD best practices and primary documentation, identify root causes and reusable components. Report shared defects upstream with reproductions, workarounds and code suggestions.
3. [complete] Draft all applicable corrections across the repository, preserving existing features and strict default-branch/release checks. Add minimal regression tests that fail before each fix, and default-off diagnostics if evidence remains insufficient.
4. [complete] Run focused checks within the container budget and manually run applicable pre-commit gates. Commit atomic steps on the prepared branch; push only to that branch.
5. [complete] Update PR title/body with reproduction, tests, evidence, closing references and any hook bypass. Ensure latest main is included, inspect the PR source diff (paginated files/blob verification after GitHub's 300-file combined-diff limit), and verify clean working tree after commit.
6. [in progress] Verify all required CI on the latest SHA; collect new logs, fix failures and automated review findings, mark PR ready, wait up to 15 minutes for reviewers, and record acceptance evidence. Do not mark unresolved criteria complete.

Constraints: no sub-agent delegation requested; memory-heavy work sequential; no local full Rust build (known >2.92 GiB compiler requirement); no geolocation collection; evidence belongs here, reusable investigation scripts in experiments/issue-198.
