# Issue #221 / PR #222: content readers drop the index option

Issue: <https://github.com/link-foundation/browser-commander/issues/221>.
Pull request: <https://github.com/link-foundation/browser-commander/pull/222>.

The issue reports that `textContent` (and `innerText`) ignore the `index`
option: on a page whose selector matches multiple elements, an indexed read
either throws a Playwright strict-mode violation or silently returns the wrong
element. The issue's suggested fix is to destructure `index` and forward it to
`getLocatorOrElement`, which already validates and honors it.

## Contents

| Path                             | What it holds                                                                |
| -------------------------------- | ---------------------------------------------------------------------------- |
| `analysis/root-cause-and-fix.md` | Root cause, the scope decision (why four functions, not two), and guards     |
| `analysis/ci-runs.md`            | The three CI states: stale-base changeset failure, Safari flake, green rerun |
| `evidence/issue-221.md`          | The issue body, verbatim                                                     |
| `evidence/local-checks.log`      | Unit tests, prettier, eslint, duplication gate, e2e-coverage gate            |

## Requirements and approach

| Requirement                             | Approach                                                              | Verification                                               |
| --------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------- |
| `textContent` honors `index`            | Destructure `index`, forward to `getLocatorOrElement` (issue's fix)   | Unit tests both engines; e2e on the issue's two-match page |
| `innerText` honors `index`              | Same fix, same file                                                   | Unit tests both engines; e2e on the issue's two-match page |
| Same defect class elsewhere in the file | `inputValue` and `getAttribute` destructured and forwarded too        | Unit tests both engines                                    |
| Backward compatibility                  | `index === undefined` keeps the previous unindexed path               | Unit test pins the un-nth'd locator call                   |
| Invalid indexes rejected                | The helper's existing `non-negative integer` validation now reachable | Unit test rejects `-1` and `1.5`                           |
| E2E regression runs in CI               | Suite wired into the parity engine-suites job (`parity.yml`)          | `e2e-suite-coverage` test passes                           |

## Outcome in short

- `js/src/elements/content.js`: all four readers forward `index`; JSDoc documents it.
- 11 new unit tests (41/41 pass in the file) and a two-engine e2e regression.
- `js/.jscpd-baseline.json` refreshed: the fix shifted the fingerprints of three
  clones that already exist on `main` (accepted); 0 new clones, following the
  `fc9cf663` precedent.
- Changeset `js/.changeset/content-index-option.md` (patch).
- CI: two failures root-caused and resolved (see `analysis/ci-runs.md`) — a
  stale base after the v0.37.1 release consumed a changeset (fixed by rebase),
  and a load-induced Safari test flake (fixed by rerunning the failed jobs).
  All 79 check runs on the head are green; the PR is MERGEABLE.
