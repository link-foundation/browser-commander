# Issue 216 dependency update

[Issue 216](https://github.com/link-foundation/browser-commander/issues/216) requests one pull request for all dependency updates and the regressions from the Dependabot merges. The GitHub sub-issues endpoint returned an empty list. The one issue comment lists default-branch runs to recheck. PR 217 had no conversation comments, inline comments, or reviews when work began.

## Requirements and implementation plan

| Requirement | Approach | Verification |
| --- | --- | --- |
| Diagnose and fix regressions after Dependabot merges #200–#213 | Compare PR and subsequent default-branch jobs by SHA. Fix packaging, API, test, or workflow errors while preserving the merged upgrades. | Historical job logs, focused reproductions where possible, and fresh PR runs. |
| Update JavaScript and TypeScript | Compare npm direct dependencies and every locked package against the registry. Update the package, browser fixture, and toolchain. Follow release notes for APIs that changed. | Fresh installs, unit tests, lint, formatting, duplication checks, package and fixture builds, real browser suites, and audits of both project locks. |
| Update Rust | Compare every crate in current manifests and lockfiles with the crates.io index. Align shared requirements, update the edition and compiler where supported, and regenerate each buildable project's lockfile. Treat captured advisory evidence as immutable. | Cargo metadata, format, Clippy, tests and build, browser suites, and RustSec audit of active locks. |
| Update Python | Use PyPI and Python release metadata, raise viable minimums, migrate incompatible calls, and resolve a development lock where compatible with the supported platforms. | Verify the resolved environments, lint, format, mypy, test, package build, browser suites, and Python advisory scan. |
| Update all Actions and infrastructure | Resolve releases, action revisions, runner and container pins, and pre-commit hooks. Apply updates wherever used. Check HTML, CSS, shell, C, and Jinja for external tools or assets. | Workflow policy, actionlint, hook checks, and CI jobs using the updated dependencies. |
| Keep automated updates in sync | Cover active manifests with Dependabot. Check the supported ecosystem names. Consider a separate updater only for files Dependabot cannot manage. | Compare config entries with manifests and supported managers. |
| Inventory before and after, including transitive dependencies | Record baseline declarations, locked versions, registry releases, and resulting resolutions. Explain exceptions using platform, upstream compatibility, historical evidence, or upstream feature constraints. | Compare each checked-in pin and active lock against registry data. |
| Migrate majors and use upstream features | Inspect upstream release notes and local usage. Adopt replacements for workarounds where available and preserve tested behavior. | Source review plus relevant test suites and reproductions. |
| Report upstream defects, missing features, and duplicated logic | Search existing reports before creating or updating one. Include affected releases, a reproducer, the workaround, and a proposed fix. Link reports from the PR. | Compare the upgrade findings with upstream reports. |
| Prepare releases and finish PR 217 | Use normal release triggers, review the final diff, verify the default branch is included, update PR metadata, and track CI and review. | Fresh PR head/SHA, clean tree, and final GitHub results. |

## Other components considered

- [npm-check-updates](https://github.com/raineorshine/npm-check-updates) rewrites direct version ranges across majors. npm's lockfile resolver handles peers, native builds, platform packages, and transitive constraints. A direct update alone cannot establish that the resolved tree is current.
- [cargo-edit](https://github.com/killercup/cargo-edit) can rewrite incompatible Cargo requirements. Cargo resolves the lock and identifies incompatible features or minimum Rust versions.
- [uv project locking](https://docs.astral.sh/uv/concepts/projects/sync/) provides a single resolver for Python environment markers and multiple platforms. An application or development lock can coexist with published library dependency ranges.
- [Dependabot options](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference) and [Renovate's pre-commit manager](https://docs.renovatebot.com/modules/manager/pre-commit/) cover different configuration formats. Prefer the existing updater for supported locations and check overlap before adding another service.
- [Dependency update practices](https://github.com/link-assistant/hive-mind/blob/main/docs/DEPENDENCY-UPDATE-BEST-PRACTICES.md) calls for registry evidence, explicit exceptions, API migrations, and auditing the actual resolved tree.
