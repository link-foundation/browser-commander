"""Apply the shared CI policies to every language workflow without YAML rewriting."""
from pathlib import Path
import re

root = Path(__file__).resolve().parents[2]
for path in (root / '.github/workflows').glob('*.yml'):
    text = path.read_text()
    text = text.replace('types: [opened, synchronize, reopened]', 'types: [opened, synchronize, reopened, ready_for_review]')
    for action in ('checkout', 'setup-node', 'setup-python'):
        text = text.replace(f'actions/{action}@v6', f'actions/{action}@v7')
    text = text.replace('macos-latest', 'macos-15').replace('windows-latest', 'windows-2025')
    text = text.replace('group: ${{ github.workflow }}-${{ github.ref }}-', "group: check-${{ github.workflow }}-${{ (github.event_name == 'pull_request' && github.event.action == 'synchronize' && github.ref) || (github.event_name == 'push' && github.sha) || github.run_id }}-")
    text = text.replace('cancel-in-progress: true', "cancel-in-progress: ${{ github.event_name == 'pull_request' && github.event.action == 'synchronize' }}")
    text = re.sub(r'(      bump_type:\n        description: [^\n]+\n        required: true\n)', r'\1        default: patch\n', text)
    if path.stem in ('js', 'rust', 'python'):
        text = text.replace("    name: Detect Changes\n", "    name: Detect Changes\n    permissions:\n      contents: read\n      actions: read\n", 1)
        text = text.replace('          GITHUB_EVENT_NAME: ${{ github.event_name }}', '          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n          GITHUB_EVENT_NAME: ${{ github.event_name }}', 1)
    if path.stem == 'python':
        text = text.replace("      - name: Setup Python\n", "      - uses: actions/setup-node@v7\n        with:\n          node-version: '24.x'\n\n      - name: Setup Python\n", 1)
        # Shared helpers affect Python's validation and release planning too.
        text = text.replace("      - 'python/**'", "      - 'python/**'\n      - 'scripts/**'", 1)
        text = text.replace('          path: python/dist/\n\n      - name: Publish to PyPI', '''          path: ${{ runner.temp }}/python-dist-raw
          skip-decompress: true
          digest-mismatch: error
        env:
          NODE_OPTIONS: --throw-deprecation

      - name: Extract verified distribution artifacts
        if: steps.version_check.outputs.should_release == 'true'
        env:
          RAW_ARTIFACTS: ${{ runner.temp }}/python-dist-raw
        run: python scripts/extract-artifacts.py "$RAW_ARTIFACTS" python/dist
        working-directory: .

      - name: Publish to PyPI''')
    if path.stem == 'quality':
        text = text.replace('npx --yes -p secretlint@13.0.7 -p @secretlint/secretlint-rule-preset-recommend@13.0.7 secretlint --secretlintignore .gitignore "**/*"', 'npm exec --yes --package=secretlint@14.1.0 -- node scripts/check-secrets.mjs')
    if path.stem == 'security':
        # Replace historical explanation and ambiguous probe with the shared classifier.
        start = text.index('      # `actions/dependency-review-action`')
        end = text.index('      - name: Review dependency changes', start)
        text = text[:start] + '''      - name: Check whether the dependency graph is enabled
        id: probe
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          REPO: ${{ github.repository }}
          BASE_SHA: ${{ github.event.pull_request.base.sha || github.sha }}
          HEAD_SHA: ${{ github.event.pull_request.head.sha || github.sha }}
          REQUIRE_GRAPH: ${{ github.event_name != 'pull_request' && '--require' || '' }}
        run: bash scripts/check-dependency-graph.sh "$BASE_SHA" "$HEAD_SHA" "$REQUIRE_GRAPH"

''' + text[end:]
        text = text.replace("    if: github.event_name == 'pull_request'\n", '', 1)
        text = text.replace("if: steps.probe.outputs.available == 'true'", "if: github.event_name == 'pull_request' && steps.probe.outputs.enabled == 'true'")
        text = text.replace('          config-file: ./.github/codeql/codeql-config.yml', '''          config-file: ./.github/codeql/codeql-config.yml
          # Retries and schedules must not try to overwrite immutable TRAP caches.
          trap-caching: false''')
        text = text.replace('        uses: github/codeql-action/analyze@v4\n', '''        uses: github/codeql-action/analyze@v4
        with:
          output: codeql-results

      - uses: actions/setup-node@v7
        with:
          node-version: '24.x'

      - name: Fail on CodeQL findings or incomplete analysis
        run: node scripts/check-codeql-results.mjs codeql-results
''')
        text = text.replace('          fail-on-severity: high', '          fail-on-severity: low')
        text = text.replace('npm audit --package-lock-only --audit-level=high', 'npm audit --package-lock-only --audit-level=low')
    path.write_text(text)
