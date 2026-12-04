"""Preserve complete PR run/job evidence and available logs without a build.

Run once after CI changes state; this is deliberately not a polling loop.
Completed runs are downloaded once. Queued runs have no log archive yet.
"""

import json
from pathlib import Path
import re
import subprocess
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = ROOT / "dev/log/issues/198/pulls/199"
REPO = "link-foundation/browser-commander"
BRANCH = "issue-198-267c57281fb5"


def api(endpoint):
    result = subprocess.run(
        ["gh", "api", endpoint, "--paginate", "--slurp"],
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(result.stdout)


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n")


def main():
    pages = api(f"repos/{REPO}/actions/runs?branch={BRANCH}&per_page=100")
    runs = [run for page in pages for run in page["workflow_runs"]]
    save(EVIDENCE / "pr-runs-validation.json", runs)
    sha = subprocess.check_output(
        ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True
    ).strip()
    latest = [run for run in runs if run["head_sha"] == sha]
    acquired = 0
    for run in runs:
        slug = re.sub(r"[^a-z0-9-]", "-", run["name"].lower())
        target = EVIDENCE / "pr-ci-logs" / f"{slug}-{run['id']}"
        jobs = api(f"repos/{REPO}/actions/runs/{run['id']}/jobs?per_page=100")
        save(target.with_suffix(".json"), jobs)
        if run["head_sha"] == sha:
            acquired += sum(bool(job.get("runner_id")) for p in jobs for job in p["jobs"])
        if run["status"] != "completed":
            continue
        log = target.with_suffix(".log")
        if log.exists() and log.stat().st_size:
            continue
        with log.open("w") as output, target.with_suffix(".stderr").open("w") as errors:
            result = subprocess.run(
                ["gh", "run", "view", str(run["id"]), "--repo", REPO, "--log"],
                stdout=output,
                stderr=errors,
                check=False,
            )
        print(run["id"], run["conclusion"], "log exit", result.returncode, flush=True)
        for page in jobs:
            for job in page["jobs"]:
                if job["conclusion"] in (None, "success", "skipped"):
                    continue
                annotations = api(f"repos/{REPO}/check-runs/{job['id']}/annotations")
                save(target.parent / f"annotations-{job['id']}.json", annotations)
    now = datetime.now(timezone.utc).isoformat()
    lines = [
        f"Captured {now}; HEAD {sha}",
        f"Current-SHA runs: {len(latest)}; jobs with an assigned runner: {acquired}",
    ]
    for run in latest:
        lines.append(
            f"{run['name']}: {run['status']}/{run['conclusion'] or 'pending'}; "
            f"created {run['created_at']}; {run['html_url']}"
        )
    (EVIDENCE / "pr-ci-current-state.txt").write_text("\n".join(lines) + "\n")
    print("\n".join(lines), flush=True)


if __name__ == "__main__":
    main()
