#!/usr/bin/env python3
"""
Detect code changes for CI/CD pipeline.

This script detects what types of files have changed between two commits
and outputs the results for use in GitHub Actions workflow conditions.

Key behavior:
- For PRs: compares PR head against base branch
- For pushes: compares the full event range, widened to a known green ancestor
- Excludes certain folders and file types from "code changes" detection
- Only considers changes in the python/ folder for this workflow

Excluded from code changes (don't require changelog fragments):
- Markdown files (*.md) in any folder
- changelog.d/ folder (changelog metadata)
- docs/ folder (documentation)
- experiments/ folder (experimental scripts)
- examples/ folder (example scripts)

Usage:
    python scripts/detect_code_changes.py

Environment variables (set by GitHub Actions):
    - GITHUB_EVENT_NAME: 'pull_request' or 'push'
    - GITHUB_BASE_SHA: Base commit SHA for PR
    - GITHUB_HEAD_SHA: Head commit SHA for PR

Outputs (written to GITHUB_OUTPUT):
    - py-changed: 'true' if any .py files changed in python/
    - tests-changed: 'true' if any tests/ files changed in python/
    - package-changed: 'true' if pyproject.toml changed in python/
    - docs-changed: 'true' if any .md files changed in python/
    - workflow-changed: 'true' if python workflow file changed
    - any-code-changed: 'true' if any code files changed in python/
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path


def set_output(name: str, value: str) -> None:
    """Write output to GitHub Actions output file."""
    output_file = os.environ.get("GITHUB_OUTPUT")
    if output_file:
        with Path(output_file).open("a") as f:
            f.write(f"{name}={value}\n")
    print(f"{name}={value}")


def get_changed_files() -> list[str]:
    """Use the same fail-closed, NUL-safe Git planner as JS and Rust."""
    helper = Path(__file__).resolve().parents[2] / "scripts" / "changed-files.mjs"
    result = subprocess.run(
        ["node", str(helper)], capture_output=True, text=True, check=True
    )
    if result.stderr:
        sys.stderr.write(result.stderr)
    files = json.loads(result.stdout)
    if not isinstance(files, list) or not all(isinstance(item, str) for item in files):
        raise ValueError("Invalid shared CI change inventory")
    return files


def is_python_file(file_path: str) -> bool:
    """Check if a file belongs to the Python package."""
    return file_path.startswith("python/")


def strip_python_prefix(file_path: str) -> str:
    """Remove the python/ prefix from a file path."""
    if file_path.startswith("python/"):
        return file_path[7:]  # len("python/") = 7
    return file_path


def is_excluded_from_code_changes(file_path: str) -> bool:
    """Check if a file should be excluded from code changes detection."""
    # Work with path relative to python/
    relative_path = strip_python_prefix(file_path)

    # Exclude markdown files in any folder
    if relative_path.endswith(".md"):
        return True

    # Exclude specific folders from code changes
    excluded_folders = ["changelog.d/", "docs/", "experiments/", "examples/"]

    return any(relative_path.startswith(folder) for folder in excluded_folders)


def detect_changes() -> None:
    """Main function to detect changes."""
    print("Detecting file changes for Python CI/CD...\n")

    all_changed_files = get_changed_files()

    # Filter to only python/ changes
    changed_files = [f for f in all_changed_files if is_python_file(f)]

    print("Changed Python files:")
    if not changed_files:
        print("  (none)")
    else:
        for file in changed_files:
            print(f"  {json.dumps(file)}")
    print()

    # Detect .py file changes in python/
    py_changed = any(f.endswith(".py") for f in changed_files)
    set_output("py-changed", "true" if py_changed else "false")

    # Detect tests/ changes in python/
    tests_changed = any(
        strip_python_prefix(f).startswith("tests/") for f in changed_files
    )
    set_output("tests-changed", "true" if tests_changed else "false")

    # Detect pyproject.toml changes in python/
    package_changed = "python/pyproject.toml" in changed_files
    set_output("package-changed", "true" if package_changed else "false")

    # Detect documentation changes (any .md file in python/)
    docs_changed = any(f.endswith(".md") for f in changed_files)
    set_output("docs-changed", "true" if docs_changed else "false")

    # Detect Python workflow changes
    workflow_changed = any(
        f == ".github/workflows/python.yml" or f.startswith("scripts/")
        for f in all_changed_files
    )
    set_output("workflow-changed", "true" if workflow_changed else "false")

    # Detect code changes (excluding docs, changelogs, experiments, examples)
    code_changed_files = [
        f for f in changed_files if not is_excluded_from_code_changes(f)
    ]

    print("\nFiles considered as code changes:")
    if not code_changed_files:
        print("  (none)")
    else:
        for file in code_changed_files:
            print(f"  {json.dumps(file)}")
    print()

    # Check if any code files changed (.py, .toml, .yml, .yaml)
    code_pattern = re.compile(r"\.(py|toml|yml|yaml)$")
    code_changed = any(code_pattern.search(f) for f in code_changed_files)
    # Also include workflow changes as code changes
    code_changed = code_changed or workflow_changed
    set_output("any-code-changed", "true" if code_changed else "false")

    print("\nChange detection completed.")


if __name__ == "__main__":
    detect_changes()
