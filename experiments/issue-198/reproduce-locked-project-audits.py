"""Compare root-only audit commands with the tracked-project regression tests."""

import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = ROOT / "dev/log/issues/198/pulls/199/nested-audits"
EVIDENCE.mkdir(exist_ok=True)
TEST = ROOT / "js/tests/unit/scripts/locked-project-audits.test.js"

with tempfile.TemporaryDirectory(prefix="issue-198-audit-before-") as temporary:
    environment = os.environ.copy()
    for ecosystem, command in {
        "npm": "npm audit --package-lock-only --audit-level=low",
        "cargo": "bash scripts/audit-lockfile.sh",
    }.items():
        helper = Path(temporary) / f"{ecosystem}-before.sh"
        helper.write_text("#!/usr/bin/env bash\nset -euo pipefail\n" + command + "\n")
        environment[f"ISSUE_198_{ecosystem.upper()}_LOCKS_SCRIPT"] = str(helper)
    before = subprocess.run(
        ["node", "--test", str(TEST)], cwd=ROOT, env=environment,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, check=False,
    )
    (EVIDENCE / "root-only-before.log").write_bytes(before.stdout)
    assert before.returncode != 0, "root-only commands must fail nested coverage"
    assert b"fail 2" in before.stdout, before.stdout.decode()

after = subprocess.run(
    ["node", "--test", str(TEST)], cwd=ROOT,
    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, check=False,
)
(EVIDENCE / "tracked-projects-after.log").write_bytes(after.stdout)
assert after.returncode == 0, after.stdout.decode()
print(json.dumps({"before_exit": before.returncode, "after_exit": after.returncode}))
