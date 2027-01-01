"""Compare all files at five pinned template checkouts with a repository commit.

Run from the repository root with a directory containing js, rust, python,
go and cpp clones. Each clone must be at the recorded commit.
"""

import csv
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

OUT = Path("dev/log/issues/264/pulls/265/templates")
WORKFLOWS = ".github/workflows/"
ROUTES = {
    "workflows": "ci-policy",
    "release": None,
    "dependabot-health": "quality",
    "dependency-audit": "security",
    "npm-lock-audit": "security",
    "rerun-infrastructure-failures": "rerun-unacquired",
    "example-app": "parity",
}
TOPICS = {
    "other-distribution": r"desktop|docker|buildx|nuget|vcpkg|conan|cmake|javascript-first|preview|deno|bun-verified",
    "artifacts": r"artifact|extract|archive|download",
    "workflow-policy": r"workflow|zizmor|concurrency|actionlint|shellcheck|pipeline-status|required-jobs|status-gate|cancel-in-progress",
    "audit": r"audit|dependenc|secret|security|codeql|sarif|analysis|deprecated|freshness|dependabot",
    "docs": r"links|pages|docs|lychee|markdown|doxyfile",
    "planner": r"comparison|changes\.|green-base|detect|scope",
    "recovery": r"rerun|acquisition|unacquired|retry|github-cli|github-api|github-actions|^log\.",
    "quality": r"lint|format|syntax|size|budget|limit|pre-commit|hooks|test|coverage",
    "publication": r"publish|release|version|crate|package|registry|manifest|bump|changelog|changeset|preflight|consumer|github|git-|push|wait-for",
}


def git(root, *args):
    return subprocess.check_output(["git", "-C", root, *args]).decode()


def tree(root, ref):
    return {
        path: meta.split()[2]
        for meta, path in (
            line.split("\t", 1) for line in git(root, "ls-tree", "-r", ref).splitlines()
        )
    }


def topic(path):
    name = Path(path).name.lower().replace("_", "-")
    for key, pattern in TOPICS.items():
        if re.search(pattern, name):
            return key
    if path.startswith(("scripts/", ".github/")):
        return "tooling"
    return "project"


def partner(language, path, local):
    if path.startswith(WORKFLOWS):
        name = Path(path).stem
        route = ROUTES.get(name, name)
        if name == "release":
            route = "quality" if language in ("cpp", "go") else language
        candidate = f"{WORKFLOWS}{route}.yml"
        if candidate in local:
            return candidate
    for candidate in (f"{language}/{path}", path):
        if candidate in local:
            return candidate
    if path.startswith(("scripts/", ".github/scripts/")):
        name = Path(path).stem.replace("_", "-")
        for candidate in sorted(local):
            if candidate.startswith(("scripts/", f"{language}/scripts/")):
                if Path(candidate).stem.replace("_", "-") == name:
                    return candidate
    return None


def main():
    base = Path(sys.argv[1])
    sha = git(".", "rev-parse", sys.argv[2]).strip()
    local = tree(".", sha)
    with (OUT / "local.tsv").open("w") as stream:
        print("revision", sha, sep="\t", file=stream)
        for name, blob in local.items():
            if re.match(r"^(\.github/|(?:\w+/)?scripts/|\.pre-commit)", name):
                print(name, blob, sep="\t", file=stream)
    for language in ("js", "rust", "python", "go", "cpp"):
        root = base / language
        ref = (OUT / f"{language}.sha").read_text().strip()
        if git(root, "rev-parse", "HEAD").strip() != ref:
            raise ValueError(f"Unexpected template checkout for {language}")
        files = tree(root, ref)
        counts = Counter()
        with (OUT / f"{language}.tsv").open("w") as stream:
            rows = csv.writer(stream, delimiter="\t", lineterminator="\n")
            rows.writerow(
                [
                    "template",
                    "area",
                    "local",
                    "comparison",
                    "template jobs",
                    "local jobs",
                ]
            )
            for name, blob in files.items():
                target = partner(language, name, local)
                area = topic(name)
                if name.startswith(("dev/", "docs/case-studies/")):
                    area = "evidence"
                elif name.startswith(WORKFLOWS):
                    area = "workflow" if target else "other-distribution"
                result = "no direct pair"
                left = right = "-"
                if target:
                    result = "identical" if blob == local[target] else "different"
                    if area == "workflow":
                        pattern = r"^  ([\w-]+):\s*(?:#.*)?$"

                        def jobs(repo, version, filename):
                            body = git(repo, "show", f"{version}:{filename}").split(
                                "\njobs:\n"
                            )[-1]
                            return ",".join(re.findall(pattern, body, re.M)) or "-"

                        left = jobs(root, ref, name)
                        right = jobs(".", sha, target)
                rows.writerow([name, area, target or "-", result, left, right])
                counts[result] += 1
        print(language, len(files), dict(counts))


if __name__ == "__main__":
    main()
