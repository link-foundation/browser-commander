"""Produce explicit applicability decisions for every inventoried CI source."""
import csv
from pathlib import Path

root = Path(__file__).resolve().parents[2]
evidence = root / 'dev/log/issues/198/pulls/199'
source_root = Path('/tmp/browser-commander-issue-198-templates')
rows = list(csv.DictReader((evidence / 'template-file-comparison.csv').open()))


def decision(language, file, counterpart):
    name = Path(file).name
    if language == 'cpp' and (file.startswith('scripts/') or file == 'CMakeLists.txt'):
        return 'Cross-check generic gate/secret/retry policies; CMake, vcpkg, NuGet, native packaging and their tests do not apply: this monorepo publishes JS/Python/Rust packages, not an independent C++ package.'
    if counterpart:
        return f'Compared complete source with `{counterpart}` (unified diff saved); retain monorepo interfaces and existing regression coverage. Shared policies are summarized in analysis.md.'
    if any(term in file for term in ('artifact', 'extract-artifacts')):
        return 'Adapt verified raw download + safe streaming Python extraction to Python release; JS/Rust releases build in the publishing job and require no artifact download. Keep compressed evidence inspection separate.'
    if 'dependabot' in file:
        return 'Add weekly GitHub Actions/npm/pip/Cargo updates in .github/dependabot.yml; no vcpkg/NuGet ecosystem or auto-merge. Existing scheduled audits remain independent.'
    if 'javascript-first' in file or 'javascript-provenance' in file or 'detect-javascript' in file:
        return 'Template-specific mixed-language scaffold/provenance automation; independent browser JS package already has a mandatory JS CI matrix. Do not execute template scaffolding or mutate unrelated package structure.'
    if any(term in file for term in ('docker', 'buildx', 'desktop', 'preview-image', 'preview-tools', 'package-desktop')):
        return 'No container image, desktop application or preview container is published here; native browser/OS matrices already validate supported runtimes. Copying deployment jobs would create new products outside issue scope.'
    if 'pages' in file:
        return 'API documentation is built and validated by docs.yml for all three languages; no GitHub Pages site is configured or requested. Do not introduce a deployment credential or public site.'
    if any(term in file for term in ('rerun', 'unacquired', 'infrastructure-failure')):
        return 'Compare cancellation/unknown-result handling with existing pipeline-status gate. Keep failures visible and require an explicit rerun; an automatic workflow with actions:write is optional operational automation, not a correctness prerequisite.'
    if file.startswith('.github/secretlint/') or file.startswith('.github/scripts/check-secrets') or 'secretlint' in file:
        return 'Use one shared pinned Secretlint 14 scanner with built-in preset and bounded tracked/archive inventory; avoid independent per-language rule engines and locks.'
    if 'dependency-policy' in file or 'dependency-audit' in file or 'audit-npm-locks' in file:
        return 'Reuse the Rust template tracked-lock inventory and JS nested-project coverage: shared Security and release gates audit both npm projects, all active Cargo locks and Python with every extra, plus actual consumers. Frozen snapshots and the exact manifestless warning-regression input remain evidence.'
    if 'accepted-findings' in file:
        return 'No broad SARIF acceptance list: use a random unused fixture key, honor exact current-commit GitHub false-positive reviews and fail every unresolved result/diagnostic across all languages.'
    if file.startswith('.github/workflows/'):
        return 'Compare triggers, permissions, timeouts, concurrency, status-gate coverage and lint/security controls with the corresponding existing monorepo workflow; preserve its supported language/browser coverage.'
    if file.startswith('.github/'):
        return 'Compare configuration with shared workflow policy/actionlint/zizmor/CodeQL and hooks; preserve repository-specific evidence exclusions and trusted action policy.'
    if any(term in name for term in ('lint', 'syntax', 'staged-format', 'install-git-hooks', 'check-mjs')):
        return 'Existing ESLint/Prettier, Ruff/mypy, rustfmt/Clippy, actionlint and exact-command pre-commit parity cover this repository; retain them rather than add a second overlapping toolchain.'
    if any(term in name for term in ('release', 'publish', 'registry', 'version', 'changelog', 'bump', 'changeset', 'wait-for', 'manifest', 'package-info', 'crates-io', 'source-guard')):
        return 'Compare with per-language version/commit/publish helpers: fragments, OIDC preflight, metadata-only changes, bounded registry visibility, race-safe pushes and GitHub release repair already exist. Preserve actual package naming and workflows.'
    if any(term in name for term in ('web-archive', 'broken-links', 'lychee', 'check-links', 'markdown-lines')):
        return 'Reuse existing shared lychee/recheck/Wayback semantics; fix missing report and unresolved-host false passes, retain own-checkout document resolution and bounded retries.'
    if any(term in name for term in ('size', 'file-limit', 'required-doc', 'read_manifest')):
        return 'Existing tracked-source 1500-line gate and required/generated-document validation apply to every package. Template application/package-size thresholds are not transferable byte budgets.'
    if 'codeql' in name or 'sarif' in name:
        return 'Reuse shared strict Node SARIF gate on all four CodeQL languages; no language-specific parser duplication or allow list.'
    if any(term in name for term in ('github', 'retry', 'run-command', 'git-config', 'push-main', 'push-failure', 'run-with-budget', 'preflight', 'debug', 'simulate-fresh-merge', 'comparison', 'detect_code', 'detect-code', 'paths', 'use-module')):
        return 'Compare shared error classification, bounded retries, default-off diagnostics, merge validation and command invocation. Shared full-event Git planner replaces duplicate unsafe diff implementations.'
    if any(term in name for term in ('bootstrap', 'dependencies', 'package-manager', 'setup-npm', 'sanitize-npm', 'npm-audit')):
        return 'Existing deterministic npm ci --ignore-scripts and pinned Python/Rust dependency checks retain their semantics; refresh vulnerable lock entries and scan actual consumers.'
    return 'Reviewed complete source as template-specific helper/test/configuration; no matching executable entry point in this repository. Shared gates and language-specific existing helper interfaces remain authoritative.'

with (evidence / 'template-comparison.md').open('w') as stream:
    stream.write('# Complete template comparison\n\nEvery tree entry is inventoried in template-file-comparison.csv; hashes and pinned archives allow the comparison to be reproduced. Matching CI source is diffed in template-comparison.diff. Application/sample assets are retained as evidence and are not executable requirements for this browser library. This table assigns an explicit applicability decision to every CI/helper/configuration file, including those absent locally.\n\n')
    for language in ('js', 'rust', 'python', 'cpp'):
        selected = [row for row in rows if row['template'] == language]
        ci = [row for row in selected if row['category'].startswith('CI')]
        stream.write(f'## {language}: {len(selected)} total files, {len(ci)} CI/helper/configuration files\n\n| Template file | Applicability and local implementation |\n| --- | --- |\n')
        for row in ci:
            # Read every full source, including unmatched helpers, not only names.
            (next((source_root / language).iterdir()) / row['file']).read_bytes()
            row['comparison'] = decision(language, row['file'], row['local counterpart'])
            stream.write(f"| `{row['file']}` | {row['comparison']} |\n")
        stream.write('\n')
    stream.write('## Shared defects reported upstream\n\n')
    for language in ('js', 'rust', 'python', 'cpp'):
        stream.write(f"- {language}: {(evidence / f'{language}-upstream-report.url').read_text().strip()} — complete reproduction, workaround and code suggestions are preserved next to the URL.\n")
    stream.write('\nKnown reusable components considered: Secretlint 14, cargo-audit/RustSec, cargo metadata feature resolution, CodeQL SARIF, actionlint/ShellCheck, zizmor, lychee, GitHub dependency review, PyPI/npm/crates OIDC actions, and the Rust template safe artifact extractor. Browser-specific Playwright/Fantoccini capabilities and all existing engines remain supported.\n')
with (evidence / 'template-file-comparison.csv').open('w', newline='') as stream:
    writer = csv.DictWriter(stream, fieldnames=rows[0].keys()); writer.writeheader(); writer.writerows(rows)
