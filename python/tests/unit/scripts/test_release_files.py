"""Distribution checks use the actual package bytes and the public registry."""

import importlib
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "scripts"))

files = importlib.import_module("check_release_files")


@pytest.mark.parametrize("language", ["rust", "python"])
def test_distribution_size(language: str, tmp_path: Path, monkeypatch) -> None:
    monkeypatch.chdir(tmp_path)
    if language == "rust":
        archive = Path("target/package/browser-commander-1.2.3.crate")
        archive.parent.mkdir(parents=True)
    else:
        archive = Path("dist/browser_commander-1.2.3.tar.gz")
        archive.parent.mkdir()
        (archive.parent / "browser_commander-1.2.3-py3-none-any.whl").write_bytes(
            b"wheel"
        )
    with pytest.raises((FileNotFoundError, ValueError)):
        files.check_size(language, "1.2.3")
    archive.write_bytes(b"small")
    files.check_size(language, "1.2.3")
    monkeypatch.setitem(files.BUDGETS, language, 4)
    with pytest.raises(ValueError, match="oversized"):
        files.check_size(language, "1.2.3")


@pytest.mark.parametrize("language", files.URLS)
def test_anonymous_check_only_retries_reads(language: str, monkeypatch) -> None:
    calls = []
    monkeypatch.setattr(
        files.subprocess,
        "run",
        lambda command, check: calls.append(command) if check else None,
    )
    files.verify_public(language, "1.2.3")
    fetch, verify = calls
    assert fetch[:2] == ["curl", "-q"]
    assert "--retry-max-time" in fetch
    assert fetch[-1].startswith("https://")
    assert "1.2.3" in fetch[-1]
    assert verify == ["gzip", "-t", fetch[-2]]
