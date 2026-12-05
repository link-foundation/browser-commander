"""Run the actual-npm policy regression against the original and fixed fixture."""

import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = ROOT / "dev/log/issues/198/pulls/199/warning-cleanup"
EVIDENCE.mkdir(exist_ok=True)
TEST = ROOT / "js/tests/unit/scripts/consumer-script-policy.test.js"

with tempfile.TemporaryDirectory(prefix="issue-198-consumer-policy-") as temporary:
    original = Path(temporary) / "before.sh"
    original.write_bytes(subprocess.check_output(
        ["git", "show", "a8f510f:experiments/issue-168/check-consumer.sh"], cwd=ROOT,
    ))
    for label, script in [("before", original), ("after", ROOT / "experiments/issue-168/check-consumer.sh")]:
        result = subprocess.run(
            ["node", "--test", str(TEST)], cwd=ROOT,
            env={**os.environ, "ISSUE_198_CONSUMER_SCRIPT": str(script)},
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, check=False,
        )
        (EVIDENCE / f"npm-policy-{label}.log").write_bytes(result.stdout)
        if label == "before":
            assert result.returncode != 0 and b"allowScripts" in result.stdout, result.stdout.decode()
        else:
            assert result.returncode == 0, result.stdout.decode()

print("Actual npm warns before; the explicit block builds the PTY and blocks SQLite after.")
