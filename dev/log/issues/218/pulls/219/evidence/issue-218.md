# Check for all false positives, false negatives, warnings and errors in CI/CD and fix them all

State: OPEN
Created: 2026-12-09T21:16:16Z
URL: https://github.com/link-foundation/browser-commander/issues/218

### Recent CI/CD runs on `main`

| Workflow | Status | Conclusion | Commit | Run |
| --- | --- | --- | --- | --- |
| pre_commit in /. - Update #1771512225 | completed | success | `4ff9baf` | [run](https://github.com/link-foundation/browser-commander/actions/runs/48168885311) |
| Graph Update: uv in /python #1771512173 | completed | success | `4ff9baf` | [run](https://github.com/link-foundation/browser-commander/actions/runs/48168875247) |
| CI Workflow Policy | completed | success | `4ff9baf` | [run](https://github.com/link-foundation/browser-commander/actions/runs/48168869539) |
| Documentation | completed | success | `4ff9baf` | [run](https://github.com/link-foundation/browser-commander/actions/runs/48168869905) |
| Feature Parity Matrix | completed | success | `4ff9baf` | [run](https://github.com/link-foundation/browser-commander/actions/runs/48168869201) |
| JS CI/CD Pipeline | completed | success | `4ff9baf` | [run](https://github.com/link-foundation/browser-commander/actions/runs/48168869292) |
| Broken Link Checker | completed | failure | `4ff9baf` | [run](https://github.com/link-foundation/browser-commander/actions/runs/48168869041) |
| Python CI/CD Pipeline | completed | success | `4ff9baf` | [run](https://github.com/link-foundation/browser-commander/actions/runs/48168869532) |
| Repository Quality Gates | completed | success | `4ff9baf` | [run](https://github.com/link-foundation/browser-commander/actions/runs/48168869162) |
| Rust CI/CD Pipeline | completed | failure | `4ff9baf` | [run](https://github.com/link-foundation/browser-commander/actions/runs/48168869204) |
| Safari WebDriver | completed | success | `4ff9baf` | [run](https://github.com/link-foundation/browser-commander/actions/runs/48168869117) |
| Security | completed | success | `4ff9baf` | [run](https://github.com/link-foundation/browser-commander/actions/runs/48168869302) |
| Browser Parity | completed | success | `5fb415e` | [run](https://github.com/link-foundation/browser-commander/actions/runs/47873970389) |

Use all the best practices from CI/CD templates (check full file tree to compare for all GitHub workflow and CI/CD scripts file), if the same issue is found in template report issue also in templates:

- https://github.com/link-foundation/js-ai-driven-development-pipeline-template
- https://github.com/link-foundation/rust-ai-driven-development-pipeline-template
- https://github.com/link-foundation/python-ai-driven-development-pipeline-template
- https://github.com/link-foundation/cpp-ai-driven-development-pipeline-template

We should compare all files, so we don't have more CI/CD errors in the future and reuse all the best practices from these templates.

Follow the CI/CD best practices collected in [https://github.com/link-assistant/hive-mind/blob/main/docs/CI-CD-BEST-PRACTICES.md](https://github.com/link-assistant/hive-mind/blob/main/docs/CI-CD-BEST-PRACTICES.md).

Please plan and execute everything in this single pull request, you have unlimited time and context, as context auto-compacts and you can continue indefinitely, until it is each and every requirement fully addressed, and everything is totally done.

---

<details>
<summary>Context collected by <code>/fix --ci-cd</code></summary>

- **Repository:** [link-foundation/browser-commander](https://github.com/link-foundation/browser-commander)
- **Default branch:** `main`
- **Latest commit:** `8fd75b3` ([commit](https://github.com/link-foundation/browser-commander/commit/8fd75b35988a0e465ab38e98c0d3b93dd24047e5)) — 0.37.0
- **CI/CD runs found:** 13 (2 not passing)

**Detected languages**

- **JavaScript** — 36.3%
- **Rust** — 27.7%
- **Python** — 24.2%
- **HTML** — 10.9%
- **Shell** — 0.8%
- **TypeScript** — 0.1%
- **CSS** — 0.0%
- **C** — 0.0%
- **Jinja** — 0.0%

**Recommended CI/CD templates**

Apply the best practices from these templates, in priority order (most-used language first):

1. **JavaScript / TypeScript** — [link-foundation/js-ai-driven-development-pipeline-template](https://github.com/link-foundation/js-ai-driven-development-pipeline-template) _(detected: JavaScript, TypeScript)_
2. **Rust** — [link-foundation/rust-ai-driven-development-pipeline-template](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template) _(detected: Rust)_
3. **Python** — [link-foundation/python-ai-driven-development-pipeline-template](https://github.com/link-foundation/python-ai-driven-development-pipeline-template) _(detected: Python)_
4. **C / C++** — [link-foundation/cpp-ai-driven-development-pipeline-template](https://github.com/link-foundation/cpp-ai-driven-development-pipeline-template) _(detected: C)_

Other detected languages without a dedicated template: HTML, Shell, CSS, Jinja.

</details>
