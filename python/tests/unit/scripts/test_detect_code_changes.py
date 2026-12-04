"""Keep unusual tracked paths from becoming GitHub workflow commands."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    import pytest

SPEC = importlib.util.spec_from_file_location(
    "detect_code_changes",
    Path(__file__).resolve().parents[3] / "scripts/detect_code_changes.py",
)
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def test_unusual_paths_remain_single_log_lines(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    filename = "python/src/name\n::notice title=untrusted::injected.py"
    monkeypatch.setattr(MODULE, "get_changed_files", lambda: [filename])
    monkeypatch.delenv("GITHUB_OUTPUT", raising=False)
    MODULE.detect_changes()
    output = capsys.readouterr().out
    assert "py-changed=true" in output
    assert "any-code-changed=true" in output
    assert "\n::notice" not in output
    assert json.dumps(filename) in output
