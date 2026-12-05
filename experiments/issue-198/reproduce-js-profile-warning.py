"""Make an unasserted profile warning fatal before the fixture correction."""

from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
TEST = "js/tests/unit/browser/launch-building-blocks.test.js"
EVIDENCE = ROOT / "dev/log/issues/198/pulls/199/warning-cleanup"
EVIDENCE.mkdir(exist_ok=True)

with tempfile.TemporaryDirectory(prefix="issue-198-profile-warning-") as temporary:
    directory = Path(temporary)
    preload = directory / "strict.cjs"
    preload.write_text("process.on('warning', warning => { throw warning; });\n")
    old = directory / "before.mjs"
    source = subprocess.check_output(["git", "show", "a8f510f:" + TEST], cwd=ROOT).decode()
    old.write_text(source.replace("../../../src/", (ROOT / "js/src").as_uri() + "/"))
    for label, test in [("before", old), ("after", ROOT / TEST)]:
        result = subprocess.run(
            ["node", "--require", str(preload), "--test", "--test-name-pattern=deep-merges", str(test)],
            cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, check=False,
        )
        (EVIDENCE / f"profile-{label}.log").write_bytes(result.stdout)
        if label == "before":
            assert result.returncode != 0 and b"PROTECTED_CHROME_PREFERENCE" in result.stdout
        else:
            assert result.returncode == 0, result.stdout.decode()

print("Unasserted profile warning fails before; explicit warning assertion passes after.")
