"""Regression tests for raw download-artifact extraction without the Node ZIP adapter."""

from __future__ import annotations

import importlib.util
import os
import stat
import zipfile
from pathlib import Path

import pytest

SPEC = importlib.util.spec_from_file_location(
    "extract_artifacts",
    Path(__file__).resolve().parents[4] / "scripts/extract-artifacts.py",
)
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def make_archive(root: Path, members: list[str]) -> Path:
    raw = root / "raw"
    raw.mkdir()
    with zipfile.ZipFile(raw / "python-dist.zip", "w") as archive:
        for name in members:
            member = zipfile.ZipInfo()
            # Preserve malicious names that ZipInfo's constructor sanitizes.
            member.filename = name
            archive.writestr(member, b"distribution")
    return raw


def test_extracts_distribution(tmp_path: Path) -> None:
    raw = make_archive(tmp_path, ["browser_commander.whl", "browser_commander.tar.gz"])
    MODULE.extract_artifacts(raw, tmp_path / "dist")
    assert (tmp_path / "dist/browser_commander.whl").read_bytes() == b"distribution"


@pytest.mark.parametrize(
    "name", ["../escape", "/absolute", "C:/drive", "back\\slash", "truncated\x00.whl"]
)
def test_rejects_unsafe_paths_before_writing(tmp_path: Path, name: str) -> None:
    raw = make_archive(tmp_path, ["valid.whl", name])
    with zipfile.ZipFile(raw / "python-dist.zip") as archive:
        assert archive.infolist()[-1].orig_filename == name
    with pytest.raises(ValueError):
        MODULE.extract_artifacts(raw, tmp_path / "dist")
    assert not (tmp_path / "dist").exists()


def test_rejects_names_normalized_by_windows_zip_reader(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    raw = make_archive(tmp_path, ["valid.whl", "back\\slash"])
    # Exercise Windows' reader normalization on every OS, including Linux CI.
    with monkeypatch.context() as context:
        context.setattr(os, "sep", "\\")
        with pytest.raises(ValueError, match="Unsafe artifact member"):
            MODULE.extract_artifacts(raw, tmp_path / "dist")
    assert not (tmp_path / "dist").exists()


def test_rejects_symlink_members(tmp_path: Path) -> None:
    raw = make_archive(tmp_path, ["valid.whl"])
    with zipfile.ZipFile(raw / "python-dist.zip", "a") as archive:
        link = zipfile.ZipInfo("link")
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        archive.writestr(link, "../escape")
    with pytest.raises(ValueError, match="member type"):
        MODULE.extract_artifacts(raw, tmp_path / "dist")
    assert not (tmp_path / "dist").exists()


def test_rejects_case_collisions_and_empty_downloads(tmp_path: Path) -> None:
    raw = make_archive(tmp_path, ["same.whl", "SAME.whl"])
    with pytest.raises(ValueError, match="Duplicate"):
        MODULE.extract_artifacts(raw, tmp_path / "dist")
    for file in raw.iterdir():
        file.unlink()
    with pytest.raises(ValueError, match="No downloaded"):
        MODULE.extract_artifacts(raw, tmp_path / "dist")


@pytest.mark.parametrize("members", [["dir", "dir/file"], ["dir/file", "dir"]])
def test_rejects_file_directory_collisions_before_writing(
    tmp_path: Path, members: list[str]
) -> None:
    raw = make_archive(tmp_path, members)
    with pytest.raises(ValueError, match="conflicts"):
        MODULE.extract_artifacts(raw, tmp_path / "dist")
    assert not (tmp_path / "dist").exists()
