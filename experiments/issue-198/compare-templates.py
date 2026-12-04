"""Inventory every template file; compare CI sources with monorepo equivalents."""

import csv
import difflib
import hashlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCES = Path('/tmp/browser-commander-issue-198-templates')
EVIDENCE = ROOT / 'dev/log/issues/198/pulls/199'


def candidates(language, path):
    if path == '.github/workflows/release.yml':
        return [f'.github/workflows/{language}.yml'] if language != 'cpp' else []
    if path.startswith('scripts/'):
        return [path, f'{language}/{path}']
    return [path]


def category(path):
    if path.startswith(('.github/', 'scripts/', 'ci/')):
        return 'CI/helper'
    if path in {'.pre-commit-config.yaml', 'package.json', 'pyproject.toml', 'Cargo.toml',
                'CMakeLists.txt', 'eslint.config.js', 'eslint.config.mjs', '.secretlintrc.json'}:
        return 'CI configuration'
    if path.startswith(('tests/', 'test/')):
        return 'template regression/example'
    return 'template application/documentation/data'


with (EVIDENCE / 'template-file-comparison.csv').open('w', newline='') as stream, (EVIDENCE / 'template-comparison.diff').open('w') as diffs:
    writer = csv.writer(stream)
    writer.writerow(['template', 'file', 'category', 'bytes', 'sha256', 'local counterpart', 'comparison'])
    for language in ('js', 'rust', 'python', 'cpp'):
        source = next((SOURCES / language).iterdir())
        for file in sorted(source.rglob('*')):
            if not file.is_file():
                continue
            path = file.relative_to(source).as_posix()
            kind = category(path)
            data = file.read_bytes()
            local = next((p for p in candidates(language, path) if (ROOT / p).is_file()), '')
            decision = 'not present; assess applicability in template-comparison.md'
            if local and kind.startswith('CI'):
                current = (ROOT / local).read_bytes()
                decision = 'identical' if current == data else 'adapted monorepo implementation; diff recorded'
                diffs.writelines(difflib.unified_diff(data.decode(errors='replace').splitlines(True), current.decode(errors='replace').splitlines(True), fromfile=f'{language}/{path}', tofile=local))
            elif not kind.startswith('CI'):
                decision = 'template-specific application, fixture or documentation; inventory retained'
            writer.writerow([language, path, kind, len(data), hashlib.sha256(data).hexdigest(), local, decision])
