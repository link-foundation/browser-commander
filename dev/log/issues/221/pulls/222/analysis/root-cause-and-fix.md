# Root cause, scope decision, and guards

## Root cause

`getLocatorOrElement` (`js/src/elements/locators.js`) accepts `index`,
validates it as a non-negative integer, and applies it: Playwright via
`locator.nth(index)`, Puppeteer via `(await page.$$(selector))[index] ?? null`.
The commander wiring spreads caller options through
(`js/src/bindings.js`: `textContentBound = (opts) => textContent({ ...opts, page, engine })`),
and `withTextSelectorSupport` (`js/src/elements/selectors.js`) also spreads
options, so `index` reaches `js/src/elements/content.js` intact.

The defect is local to `content.js`: every reader destructured only
`{ page, engine, selector }` and then passed an explicit object to
`getLocatorOrElement`, so the caller's `index` was dropped before the helper
ever saw it. Consequences per reader:

| Reader         | Behavior with a multi-match selector and `index` set        |
| -------------- | ----------------------------------------------------------- |
| `textContent`  | Playwright strict-mode violation; Puppeteer reads element 0 |
| `innerText`    | Playwright strict-mode violation; Puppeteer reads element 0 |
| `inputValue`   | Reads element 0's value silently on both engines            |
| `getAttribute` | Reads element 0's attribute silently on both engines        |

The issue reports the `textContent`/`innerText` half; the other two have the
identical defect in the same file.

## Scope decision: why four functions, not two

The issue's suggested fix names `textContent`/`innerText`. `inputValue` and
`getAttribute` were fixed in the same PR because they are the same defect one
function away: same file, same dropped option, same silent-wrong-element
outcome. Leaving them broken would keep the trap for the next caller and
require a follow-up PR for a one-line-per-function change. The fix is
backward compatible: `index === undefined` keeps the previous behavior, since
the helper only calls `nth()` when `index !== undefined`.

The issue's workaround file (`src/providers/browser-session.ts`) belongs to a
different project; it does not exist in this repository and needed no action.

## Guards

- Unit tests (`js/tests/unit/elements/content.test.js`,
  `describe('content index option (issue #221)')`): a loop over the four
  readers pins that Playwright receives `nth(1)` and Puppeteer receives the
  second element; `index: 0` selects the first match on both engines; `-1`
  and `1.5` are rejected with the helper's validation message; omitting
  `index` leaves the locator un-nth'd (the pre-fix path).
- E2E regression (`js/tests/e2e/issue-221-index-option.e2e.test.js`):
  reproduces the issue's page (`<div class="m">first</div><div class="m">second</div>`)
  on playwright and puppeteer via `setContent`, asserting both indexed reads
  return `second`. Wired into the parity engine-suites job, which the
  `e2e-suite-coverage` test enforces, so the suite cannot rot into a no-op.

## Duplication gate note

The fix adds `index,` to the four already-structurally-similar reader bodies.
Three clones among them already exist on `main` (lines 40/69/73, accepted in
`.jscpd-baseline.json`); the added line shifted their fingerprints, so the
baseline was refreshed with `npm run check:duplication:update` — 3 fingerprints
moved, 0 new clones. This follows the `fc9cf663` precedent ("baseline the
import-block clones moved by the #128 changes"). The new test code is
loop-driven over the four readers and adds no clones of its own.

## Local environment note

The full unit suite shows 41 failures on this machine (node 20.15.1), but the
failure set is identical to a clean `main` worktree — all pre-existing
environment artifacts (browser-profile, migration, script-suite tests that CI
passes on node 26). The content test file itself is 41/41 green.
