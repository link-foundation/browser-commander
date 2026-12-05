Additional reproducible change-detection defect at ea8492c: source renames into excluded documentation paths can skip the C++ matrix.

Reproduce in a temporary Git repository with `git config diff.renames true`: commit `source.cpp`, then `git mv source.cpp docs/moved.md` and commit. Set `GITHUB_EVENT_NAME=push` and `GITHUB_EVENT_BEFORE` to the source commit, import `scripts/detect_code_changes.py`, and call `get_changed_files()` and `classify()` from that repository. Actual output:

```
Original paths: ['docs/moved.md']
Original classification: {'any-code-changed': False, 'cpp-changed': False, 'docs-changed': True}
Corrected paths: ['docs/moved.md', 'source.cpp']
Corrected classification: {'any-code-changed': True, 'cpp-changed': True, 'docs-changed': True}
```

The deleted compiled source must trigger build/tests. The same issue exists in all three `git diff --name-only` paths (PR, push, parent fallback). Workaround: disable rename detection in the planner (`--no-renames`) so both sides are included. Suggested change: use `git diff --no-renames --name-only -z` and split on NUL; use NUL-delimited `ls-tree` too. This also handles newlines and Git's quoted non-ASCII names. Add real temporary-Git regressions for push/PR source-to-docs renames and unusual filenames. Quote filenames with `json.dumps()` when printing them so embedded newlines cannot create workflow commands.

The pinned JS, Python and Rust templates already use `--no-renames`; C++ is the remaining template gap. Browser Commander's shared planner now has the same correction and regression in https://github.com/link-foundation/browser-commander/pull/199. Reusable reproducer and output: `experiments/issue-198/reproduce-cpp-rename.py` and `dev/log/issues/198/pulls/199/cpp-rename-reproduction.log` on that branch. No source or feature removal is required.
