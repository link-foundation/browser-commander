"""Download run metadata and full logs without executing any build."""

import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = ROOT / 'dev/log/issues/198/pulls/199'
REPO = 'link-foundation/browser-commander'


def collect_run(run):
    run_id = str(run['id'])
    name = run['name'].lower().replace(' ', '-')
    target = EVIDENCE / 'ci-logs' / f'{name}-{run_id}'
    target.parent.mkdir(parents=True, exist_ok=True)
    for suffix, args in [
        ('.json', ['api', f'repos/{REPO}/actions/runs/{run_id}/jobs', '--paginate', '--slurp']),
        ('.log', ['run', 'view', run_id, '--repo', REPO, '--log']),
    ]:
        output = target.with_suffix(suffix)
        if output.exists() and output.stat().st_size:
            continue
        with output.open('w') as stream, target.with_suffix(suffix + '.stderr').open('w') as errors:
            result = subprocess.run(['gh', *args], stdout=stream, stderr=errors, check=False)
        print(run_id, suffix, result.returncode, output.stat().st_size, flush=True)


if __name__ == '__main__':
    for item in json.loads((EVIDENCE / 'main-latest-runs.json').read_text()):
        collect_run(item)
