"""Reproduce the Windows scheduling failure without requiring Windows or Chrome."""

import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
TEST = "python/tests/unit/browser/test_launch_diagnostics.py"
EVIDENCE = ROOT / "dev/log/issues/198/pulls/199/launch-diagnostics"
EVIDENCE.mkdir(exist_ok=True)

with tempfile.TemporaryDirectory(prefix="issue-198-launch-") as temporary:
    directory = Path(temporary)
    old = directory / "test_before.py"
    old.write_bytes(subprocess.check_output(["git", "show", "d3bf5b3:" + TEST], cwd=ROOT))
    (directory / "conftest.py").write_text('''
import pytest
from browser_commander.browser import real_browser

@pytest.fixture(autouse=True)
def delayed_interpreter(monkeypatch):
    original = real_browser.start_process
    async def spawn(executable, arguments, **options):
        # A finite 1.1-second startup delay exceeds the original 1-second
        # endpoint deadline. The launcher's cleanup kills and reaps this child.
        return await original(executable, ["-c", "import time; time.sleep(1.1); raise SystemExit(2)"], **options)
    monkeypatch.setattr(real_browser, "start_process", spawn)
''')
    environment = {**os.environ, "PYTHONPATH": str(ROOT / "python/src")}
    before = subprocess.run(
        [sys.executable, "-m", "pytest", "-c", str(ROOT / "python/pyproject.toml"),
         str(old) + "::test_bad_executable_preserves_stderr_and_cleanup", "-q"],
        cwd=ROOT, env=environment, stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT, check=False,
    )
    (EVIDENCE / "delayed-interpreter-before.log").write_bytes(before.stdout)
    assert before.returncode == 1 and b"startup_timeout" in before.stdout, before.stdout.decode()

after = subprocess.run(
    [sys.executable, "-m", "pytest", TEST, "-q", "-W", "error"],
    cwd=ROOT, env=environment, stdout=subprocess.PIPE,
    stderr=subprocess.STDOUT, check=False,
)
(EVIDENCE / "deterministic-after.log").write_bytes(after.stdout)
assert after.returncode == 0, after.stdout.decode()
print("Delayed-interpreter reproduction fails before; deterministic diagnostics pass after.")
