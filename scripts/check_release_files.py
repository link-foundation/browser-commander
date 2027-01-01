"""Check the files a registry receives and the archive a reader can download."""

import argparse
import json
import re
import subprocess
import tempfile
import tomllib
from pathlib import Path

# Each workflow runs in its package directory. Use the post-bump manifest,
# including for manual releases, and fixed public hosts without client config.
BUDGETS = {"rust": 10 * 1024 * 1024, "python": 99_000_000}
URLS = {
    "js": "https://registry.npmjs.org/browser-commander/-/browser-commander-{}.tgz",
    "python": "https://files.pythonhosted.org/packages/source/b/browser-commander/browser_commander-{}.tar.gz",
    "rust": "https://static.crates.io/crates/browser-commander/browser-commander-{}.crate",
}


def package_version(language: str) -> str:
    if language == "js":
        version = json.loads(Path("package.json").read_text())["version"]
    else:
        name, section = (
            ("Cargo.toml", "package")
            if language == "rust"
            else ("pyproject.toml", "project")
        )
        version = tomllib.loads(Path(name).read_text())[section]["version"]
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?", version):
        raise ValueError(f"Invalid package version {version!r}")
    return version


def check_size(language: str, version: str) -> None:
    if language == "rust":
        files = [Path("target/package") / f"browser-commander-{version}.crate"]
    elif language == "python":
        dist = Path("dist")
        wheels = list(dist.glob(f"browser_commander-{version}-*.whl"))
        if not wheels:
            raise ValueError("Expected a wheel")
        files = [*wheels, dist / f"browser_commander-{version}.tar.gz"]
    else:
        raise ValueError("Use npm-pack-result.mjs for npm pack JSON")
    budget = BUDGETS[language]
    for path in files:
        size = path.stat().st_size
        print(f"{path}: {size} bytes, budget {budget}")
        if not path.is_file() or path.is_symlink() or not 0 < size <= budget:
            raise ValueError(f"Invalid or oversized distribution {path}")


def verify_public(language: str, version: str) -> None:
    url = URLS[language].format(version)
    print(f"Checking anonymous download of {url}", flush=True)
    # Retry reads while publication propagates. Never repeat the upload to
    # check its outcome. -q prevents credentials from a user's curl config.
    with tempfile.TemporaryDirectory() as temp:
        archive = Path(temp) / "download"
        subprocess.run(
            [
                "curl",
                "-q",
                "--fail",
                "--location",
                "--silent",
                "--show-error",
                "--proto",
                "=https",
                "--retry",
                "12",
                "--retry-all-errors",
                "--retry-max-time",
                "960",
                "--max-time",
                "60",
                "--output",
                str(archive),
                url,
            ],
            check=True,
        )
        subprocess.run(["gzip", "-t", str(archive)], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("language", choices=URLS)
    parser.add_argument("--public", action="store_true")
    args = parser.parse_args()
    check = verify_public if args.public else check_size
    check(args.language, package_version(args.language))
