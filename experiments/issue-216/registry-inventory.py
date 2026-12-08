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


def inventory(ref):
    if ref:
        paths = subprocess.check_output(["git", "ls-tree", "-r", "--name-only", ref])
    else:
        paths = subprocess.check_output(["git", "ls-files", "--cached", "--others", "--exclude-standard"])
    for path in sorted(set(paths.decode().splitlines())):
        if path.startswith("dev/log/"):
            continue
        if path.endswith("/package.json"):
            document = json.loads(read(path, ref))
            for section in ("dependencies", "devDependencies", "optionalDependencies", "peerDependencies"):
                for name, value in document.get(section, {}).items():
                    yield "npm", path, name, "manifest", value
        elif path.endswith("/package-lock.json"):
            for location, package in json.loads(read(path, ref))["packages"].items():
                if location and "version" in package:
                    name = package.get("name", location.rsplit("node_modules/", 1)[-1])
                    yield "npm", path, name, "lock", package["version"]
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
            request = Request(url, headers={"User-Agent": "browser-commander-dependency-inventory"})
            with urlopen(request, timeout=25) as response:
                if registry == "cargo":
                    versions = (json.loads(item) for item in response)
                    stable = (item["vers"] for item in versions if not item["yanked"] and "-" not in item["vers"])
                    release = max(stable, key=lambda version: tuple(int(part) for part in version.split("+")[0].split(".")))
                elif registry == "npm":
                    release = json.load(response)["version"]
                else:
                    release = json.load(response)["info"]["version"]
            return key, (release, url)
        except (OSError, ValueError, KeyError) as error:
            if attempt == 2:
                return key, (f"unavailable ({error})", url)


def grouped(ref):
    versions = defaultdict(set)
    for registry, path, package, kind, value in inventory(ref):
        versions[registry, path, package, kind].add(value)
    return versions


def main():
    before, after = grouped(sys.argv[1]), grouped("")
    keys = sorted(before.keys() | after.keys())
    packages = sorted({(registry, name) for registry, _, name, _ in keys})
    with ThreadPoolExecutor(max_workers=8) as pool:
        releases = dict(pool.map(latest, packages))
    writer = csv.writer(sys.stdout, delimiter="\t", lineterminator="\n")
    writer.writerow(["registry", "file", "package", "kind", "baseline", "current", "latest", "registry_url"])
    for key in keys:
        registry, _, package, _ = key
        release, url = releases[registry, package]
        writer.writerow([*key, "; ".join(sorted(before[key])), "; ".join(sorted(after[key])), release, url])


if __name__ == "__main__":
    main()
