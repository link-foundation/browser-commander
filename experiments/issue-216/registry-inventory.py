"""Write direct and locked dependency versions alongside registry releases."""

import csv
import json
import re
import subprocess
import sys
import tomllib
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote
from urllib.request import Request, urlopen


def read(path, ref):
    if ref:
        return subprocess.check_output(["git", "show", f"{ref}:{path}"]).decode()
    with open(path, encoding="utf-8") as source:
        return source.read()


def cargo_tables(document):
    for group in [document, *document.get("target", {}).values()]:
        for section in ("dependencies", "dev-dependencies", "build-dependencies"):
            yield from group.get(section, {}).items()


def npm_name(location, package):
    return package.get("name", location.rsplit("node_modules/", 1)[-1])


def inventory(ref):
    if ref:
        paths = subprocess.check_output(["git", "ls-tree", "-r", "--name-only", ref])
    else:
        paths = subprocess.check_output(
            ["git", "ls-files", "--cached", "--others", "--exclude-standard"]
        )
    for path in sorted(set(paths.decode().splitlines())):
        if path.startswith("dev/log/"):
            continue
        if path.endswith("/package.json"):
            document = json.loads(read(path, ref))
            for section in (
                "dependencies",
                "devDependencies",
                "optionalDependencies",
                "peerDependencies",
            ):
                for name, value in document.get(section, {}).items():
                    yield "npm", path, name, "manifest", value
        elif path.endswith("/package-lock.json"):
            for location, package in json.loads(read(path, ref))["packages"].items():
                if location and "version" in package:
                    yield (
                        "npm",
                        path,
                        npm_name(location, package),
                        "lock",
                        package["version"],
                    )
        elif path.endswith("/Cargo.toml"):
            for name, value in cargo_tables(tomllib.loads(read(path, ref))):
                if isinstance(value, dict):
                    name, value = value.get("package", name), value.get("version")
                if value:
                    yield "cargo", path, name, "manifest", value
        elif path.endswith("/Cargo.lock"):
            for package in tomllib.loads(read(path, ref))["package"]:
                if package.get("source", "").startswith("registry+"):
                    yield "cargo", path, package["name"], "lock", package["version"]
        elif path == "python/pyproject.toml":
            document = tomllib.loads(read(path, ref))
            project = document["project"]
            groups = [
                document["build-system"]["requires"],
                project["dependencies"],
                *project["optional-dependencies"].values(),
                *document.get("dependency-groups", {}).values(),
            ]
            for group in groups:
                for value in group:
                    name = re.match(r"[\w.-]+", value)[0]
                    yield "pypi", path, name.lower(), "manifest", value
        elif path == "python/uv.lock":
            for package in tomllib.loads(read(path, ref))["package"]:
                if "registry" in package["source"]:
                    yield "pypi", path, package["name"], "lock", package["version"]


def cargo_url(name):
    if len(name) < 3:
        directory = str(len(name))
    elif len(name) == 3:
        directory = f"3/{name[0]}"
    else:
        directory = f"{name[:2]}/{name[2:4]}"
    return f"https://index.crates.io/{directory}/{name}"


def latest(key):
    registry, name = key
    if registry == "cargo":
        url = cargo_url(name)
    elif registry == "npm":
        url = f"https://registry.npmjs.org/{quote(name, safe='@')}/latest"
    else:
        url = f"https://pypi.org/pypi/{name}/json"

    for attempt in range(3):
        try:
            request = Request(
                url, headers={"User-Agent": "browser-commander-dependency-inventory"}
            )
            with urlopen(request, timeout=25) as response:
                if registry == "cargo":
                    versions = {
                        item["vers"]: item for item in map(json.loads, response)
                    }
                    stable = (
                        version
                        for version, item in versions.items()
                        if not item["yanked"] and "-" not in version.split("+", 1)[0]
                    )
                    release = max(
                        stable,
                        key=lambda version: tuple(
                            int(part) for part in version.split("+")[0].split(".")
                        ),
                    )
                elif registry == "npm":
                    release = json.load(response)["version"]
                else:
                    release = json.load(response)["info"]["version"]
            return key, (release, url, versions if registry == "cargo" else {})
        except (OSError, ValueError, KeyError) as error:
            if attempt == 2:
                return key, (f"unavailable ({error})", url, {})


def grouped(ref):
    versions = defaultdict(set)
    for registry, path, package, kind, value in inventory(ref):
        versions[registry, path, package, kind].add(value)
    return versions


def npm_requirements(path):
    packages = json.loads(read(path, ""))["packages"]
    for location, parent in packages.items():
        sections = (
            "dependencies",
            "optionalDependencies",
            "devDependencies",
            "peerDependencies",
        )
        for section in sections:
            for name, constraint in parent.get(section, {}).items():
                base = location
                while True:
                    resolved = packages.get(f"{base}/node_modules/{name}".lstrip("/"))
                    if resolved is not None or not base:
                        break
                    base = base.rpartition("/node_modules/")[0]
                if resolved is not None:
                    label = (
                        f"{npm_name(location, parent)}@{parent.get('version', '')}"
                        if location
                        else "root"
                    )
                    yield name, resolved["version"], f"{label} {constraint}"


def cargo_requirements(path, releases):
    packages = tomllib.loads(read(path, ""))["package"]
    resolved = defaultdict(list)
    for package in packages:
        resolved[package["name"]].append(package["version"])
    for parent in packages:
        label = f"{parent['name']}@{parent['version']}"
        records = releases.get(("cargo", parent["name"]), (None, None, {}))[2]
        declaration = records.get(parent["version"])
        if declaration:
            requirements = defaultdict(set)
            for dep in declaration["deps"]:
                requirements[dep.get("package") or dep["name"]].add(dep["req"])
        else:
            manifest = path.removesuffix("Cargo.lock") + "Cargo.toml"
            requirements = defaultdict(set)
            for name, value in cargo_tables(tomllib.loads(read(manifest, ""))):
                if isinstance(value, dict):
                    name, value = value.get("package", name), value.get("version")
                if value:
                    requirements[name].add(value)
        for dependency in parent.get("dependencies", []):
            name, *details = dependency.split()
            version = details[0] if details else resolved[name][0]
            for constraint in requirements[name]:
                yield name, version, f"{label} {constraint}"


def write_constraints(destination, after, releases):
    edges = {}
    with open(destination, "w", encoding="utf-8", newline="") as output:
        writer = csv.writer(output, delimiter="\t", lineterminator="\n")
        writer.writerow(
            ["registry", "lockfile", "package", "resolved", "latest", "reason"]
        )
        for (registry, path, package, kind), versions in sorted(after.items()):
            if kind != "lock":
                continue
            release = releases[registry, package][0]
            for version in sorted(versions - {release}):
                if path == "experiments/issue-128/cargo-audit-warnings/Cargo.lock":
                    reason = "Historical advisory evidence with no Cargo manifest"
                elif registry == "pypi":
                    reason = "Check upstream requirements and Python markers with uv tree --locked --invert"
                else:
                    if path not in edges:
                        edges[path] = defaultdict(set)
                        requirements = (
                            npm_requirements(path)
                            if registry == "npm"
                            else cargo_requirements(path, releases)
                        )
                        for name, selected, constraint in requirements:
                            edges[path][name, selected].add(constraint)
                    reason = ", ".join(sorted(edges[path][package, version]))
                writer.writerow([registry, path, package, version, release, reason])


def main():
    before, after = grouped(sys.argv[1]), grouped("")
    keys = sorted(before.keys() | after.keys())
    packages = sorted({(registry, name) for registry, _, name, _ in keys})
    with ThreadPoolExecutor(max_workers=8) as pool:
        releases = dict(pool.map(latest, packages))
    writer = csv.writer(sys.stdout, delimiter="\t", lineterminator="\n")
    writer.writerow(
        [
            "registry",
            "file",
            "package",
            "kind",
            "baseline",
            "current",
            "latest",
            "registry_url",
        ]
    )
    for key in keys:
        registry, _, package, _ = key
        release, url, _ = releases[registry, package]
        writer.writerow(
            [
                *key,
                "; ".join(sorted(before[key])),
                "; ".join(sorted(after[key])),
                release,
                url,
            ]
        )
    if len(sys.argv) > 2:
        write_constraints(sys.argv[2], after, releases)


if __name__ == "__main__":
    main()
