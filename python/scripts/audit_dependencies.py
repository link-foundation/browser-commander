#!/usr/bin/env python3
"""Resolve and audit every Python dependency surface this package ships.

Run with `uv run --locked --group audit python scripts/audit_dependencies.py`.
The locked auditor inspects a throwaway virtual environment where pip has
independently resolved the package and its extras.

Every declared extra is installed, because a vulnerability in an optional
driver (playwright, selenium) reaches users who ask for that extra.
"""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import tomllib
from pathlib import Path

DEPENDENCY_SURFACES = ("pyproject.toml",)


def run(command: list[str], *, cwd: Path, capture: bool = False) -> str:
    """Run a command, failing the audit when dependency resolution fails.

    Output is streamed by default. Capturing it would hide the pip-audit table
    on the run that matters: `subprocess.run(check=True)` raises before the
    captured text is printed, leaving the job log with an exit status and no
    advisory. Only the caller that needs a value back asks for `capture`.
    """
    completed = subprocess.run(
        command,
        cwd=cwd,
        check=True,
        text=True,
        stdout=subprocess.PIPE if capture else None,
    )
    if not capture:
        return ""
    output = completed.stdout.strip()
    if output:
        print(output)
    return output


def python_executable(venv: Path) -> Path:
    """Return the Python executable for a virtual environment."""
    scripts_directory = "Scripts" if sys.platform == "win32" else "bin"
    executable = "python.exe" if sys.platform == "win32" else "python"
    return venv / scripts_directory / executable


def project_install_target(project_root: Path) -> str:
    """Build an install target that resolves every declared optional extra."""
    pyproject_path = project_root / "pyproject.toml"
    with pyproject_path.open("rb") as pyproject_file:
        pyproject = tomllib.load(pyproject_file)
    extras = sorted(pyproject.get("project", {}).get("optional-dependencies", {}))
    return f".[{','.join(extras)}]" if extras else "."


def only_unused_image_math(project_root: Path, report: Path) -> bool:
    """Check applicability of the single unpatched Pillow 13 advisory."""
    dependencies = json.loads(report.read_text(encoding="utf-8"))["dependencies"]
    findings = [
        (package["name"], package["version"], advisory["id"], advisory["fix_versions"])
        for package in dependencies
        for advisory in package["vulns"]
    ]
    if findings != [("pillow", "13.0.0", "CVE-2026-137940", [])]:
        return False

    # GHSA-rr9w-vmjp-9cg9 requires explicit ImageMath integer arithmetic.
    # Revisit if our reviewed use of Pillow changes or a fix becomes available.
    source = project_root / "src" / "browser_commander"
    imports: list[tuple[str, str]] = []
    for path in source.rglob("*.py"):
        text = path.read_text(encoding="utf-8")
        if "ImageMath" in text or "_imagingmath" in text:
            return False
        imports.extend(
            (path.relative_to(source).as_posix(), line.strip())
            for line in text.splitlines()
            if "PIL" in line
        )
    return sorted(imports) == [
        ("capture.py", "from PIL import Image"),
        ("capture_viewport.py", "from PIL import Image"),
    ]


def audit(project_root: Path, arguments: list[str]) -> None:
    """Keep the full audit, including the evidence for any applicability decision."""
    with tempfile.TemporaryDirectory(prefix="audit-report-") as directory:
        report = Path(directory) / "report.json"
        try:
            run(
                [
                    sys.executable,
                    "-m",
                    "pip_audit",
                    "--strict",
                    *arguments,
                    "--format",
                    "json",
                    "--desc",
                    "off",
                    "--output",
                    str(report),
                ],
                cwd=project_root,
            )
        except subprocess.CalledProcessError as error:
            if report.is_file():
                print(report.read_text(encoding="utf-8"), flush=True)
                if error.returncode == 1 and only_unused_image_math(
                    project_root, report
                ):
                    print(
                        "::notice::CVE-2026-137940 affects Pillow ImageMath. "
                        "Browser Commander uses only PIL.Image for capture. "
                        "Upgrade Pillow when a patched release is available."
                    )
                    return
            raise


def audit_dependencies(project_root: Path) -> None:
    """Resolve application dependencies in isolation and audit the result."""
    missing = [
        surface
        for surface in DEPENDENCY_SURFACES
        if not (project_root / surface).is_file()
    ]
    if missing:
        message = f"Unmapped or missing dependency surfaces: {', '.join(missing)}"
        raise FileNotFoundError(message)

    with tempfile.TemporaryDirectory(prefix="dependency-audit-") as temporary:
        temporary_root = Path(temporary)
        target_venv = temporary_root / "target"
        # `--without-pip`: pip and setuptools are the installer, not something
        # this package declares or ships. Leaving them in the target
        # environment makes every advisory against pip itself fail the audit -
        # PYSEC-2026-3721 (pip < 26.2) did exactly that on the first run - which
        # is a false positive against this repository's dependency surface.
        run(
            [sys.executable, "-m", "venv", "--without-pip", str(target_venv)],
            cwd=project_root,
        )
        target_python = python_executable(target_venv)
        run(
            [
                sys.executable,
                "-m",
                "pip",
                "--python",
                str(target_python),
                "install",
                project_install_target(project_root),
            ],
            cwd=project_root,
        )
        site_packages = run(
            [
                str(target_python),
                "-c",
                "import sysconfig; print(sysconfig.get_paths()['purelib'])",
            ],
            cwd=project_root,
            capture=True,
        )
        audit(project_root, ["--path", site_packages, "--skip-editable"])


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    if len(sys.argv) == 3 and sys.argv[1] == "--locked-requirements":
        audit(root, ["--disable-pip", "--require-hashes", "-r", sys.argv[2]])
    elif len(sys.argv) == 1:
        audit_dependencies(root)
    else:
        raise SystemExit("Usage: audit_dependencies.py [--locked-requirements FILE]")
