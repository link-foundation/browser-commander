# PR 197: hosted Chrome documentation review

PR: <https://github.com/link-foundation/browser-commander/pull/197>

No issue or required sub-issue is linked to this PR. Its original description
requests a JavaScript hosted Chrome attachment example. The maintainer's
[follow-up](https://github.com/link-foundation/browser-commander/pull/197#issuecomment-7422131872)
requests a correctness check and consistency across the other documentation.
Historical changelogs, case studies, and frozen evidence remain historical.

## Requirements and verification plan

- [x] Check the original example against the public connector and current
      Playwright/provider documentation: full browser CDP URL, engine options,
      selected/empty tabs, error privacy, and disconnect behavior.
- [x] Align the root, JavaScript/source, Python, Rust, navigation, engine,
      parity, and hand-off guides; distinguish local launch configuration from
      provider-managed configuration and WebDriver from CDP.
- [x] Execute the exact README snippet with the real connector and mocked
      Playwright transport, including failure cleanup and credential-free errors.
- [x] Verify attachment/disconnection against a disposable local Chrome using
      only synthetic data; check that a fresh client sees the original page.
- [x] Run applicable pre-commit equivalents manually, focused connector tests,
      documentation generation, and release changeset validation.
- Finalization: review the complete PR diff, include current main, push only the
  prepared branch, update the PR description, check current-SHA CI and review
  feedback, mark ready, and leave the working tree clean. The native active goal
  tracks this work; the live PR description/checks record its outcome.

## Reproducible checks

From `js/` after `npm ci --ignore-scripts --omit=optional`:

```sh
node scripts/run-tests.mjs --reporter spec tests/unit/browser/hosted-chrome-docs.test.js tests/unit/browser/connector.test.js tests/unit/browser/connection-stage.test.js tests/unit/browser/issue-160-connector.test.js
```

The six documentation tests extract the snippet directly from `js/README.md`.
They preserve an authenticated synthetic WSS path/query, select a visible tab,
allow a blank new tab, require the environment variable, and check connection,
title-read, and disconnect failures. The connector is real; only the transport
and raw engine handles are mocked. These tests run in the existing JS CI suite.

For a real browser, from the repository root:

```sh
CHROME_PATH=/usr/bin/google-chrome CHROME_NO_SANDBOX=true node experiments/pr-197/verify-attachment.mjs
```

The local experiment uses a disposable profile and synthetic page on loopback.
It runs the README snippet in a separate Node process, checks browser/tab
survival with a fresh connection, and tests an unavailable endpoint containing
a synthetic secret. It does not contact a hosted service or validate provider
authentication, billing, TLS, or lifecycle controls.

## Findings

The original example correctly passes `wsEndpoint` to Playwright
`chromium.connectOverCDP`, closes the connected browser handle in `finally`,
and suppresses raw errors. Its surrounding documentation needed to distinguish
the connection timeout from an overall deadline and describe blank-tab and
engine-specific lifecycle behavior. Python's connector stops its own Playwright
driver through `result.browser.close()`; its `result.close` is unset. Rust's
attached `LaunchResult::close()` has no owned closer and is a no-op.

The current dependency manifests also contradicted the old Command Stream
versions in the engine/navigation guides; those current guides now match the
manifests. Historical research is labeled as historical.

JSDoc renders the README without GitHub's automatic heading anchors and does
not publish the shared Markdown guides beside it. New links in the JavaScript
README therefore use their canonical GitHub URLs so they also work in the
generated API documentation. The duplication baseline accepts four updated
fragments from the already mirrored package/source READMEs; no new application
code clone was accepted.

## Local results

- All 19 focused tests pass, including the six README cases.
- The real-Chrome experiment passes: title read, separate client exit,
  original tab survival, fresh attach, and credential-free failure output.
- ESLint, Prettier, duplication, required docs, file line limits, repository
  script lint, JSDoc generation, changeset validation, and diff checks pass.
- The `pre-commit` tool is unavailable and no hook is installed in this clone.
  Applicable checks are run manually before committing; no `--no-verify` or
  hook-disabling environment override is used.
- No Rust compiler/build or full local test suite is needed for these docs and
  focused JavaScript tests. The existing CI workflows validate the final SHA.
