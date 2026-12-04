#!/usr/bin/env python3
"""Reproduce a source-to-docs rename being omitted by the pinned C++ planner."""

import importlib.util
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def main():
    template = Path(sys.argv[1]).resolve()
    sys.path.insert(0, str(template / "scripts"))
    spec = importlib.util.spec_from_file_location(
        "cpp_change_detector", template / "scripts/detect_code_changes.py"
    )
    assert spec and spec.loader
    detector = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(detector)
    with tempfile.TemporaryDirectory(prefix="issue-198-cpp-rename-") as directory:
        def git(*args):
            return subprocess.check_output(
                ["git", "-C", directory, *args], text=True, stderr=subprocess.STDOUT
            ).strip()

        git("init", "--quiet")
        git("config", "user.name", "Regression")
        git("config", "user.email", "regression@example.invalid")
        git("config", "diff.renames", "true")
        root = Path(directory)
        (root / "source.cpp").write_text("int answer() { return 42; }\n")
        git("add", ".")
        git("commit", "--quiet", "-m", "source")
        before = git("rev-parse", "HEAD")
        (root / "docs").mkdir()
        git("mv", "source.cpp", "docs/moved.md")
        git("commit", "--quiet", "-m", "move source into docs")
        os.environ.update(GITHUB_EVENT_NAME="push", GITHUB_EVENT_BEFORE=before)
        original = Path.cwd()
        try:
            os.chdir(root)
            actual = detector.get_changed_files()
            expected = git("diff", "--no-renames", "--name-only", "-z", before, "HEAD")
            corrected = [path for path in expected.split("\0") if path]
            print("Original paths:", actual)
            print("Original classification:", detector.classify(actual))
            print("Corrected paths:", corrected)
            print("Corrected classification:", detector.classify(corrected))
            assert not detector.classify(actual)["cpp-changed"]
            assert detector.classify(corrected)["cpp-changed"]
        finally:
            os.chdir(original)


if __name__ == "__main__":
    main()
