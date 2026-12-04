"""Pin and archive the complete trees of the four requested templates."""

import json
from pathlib import Path
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = ROOT / 'dev/log/issues/198/pulls/199/templates'
EXTRACTED = Path('/tmp/browser-commander-issue-198-templates')

for language in ('js', 'rust', 'python', 'cpp'):
    repo = f'link-foundation/{language}-ai-driven-development-pipeline-template'
    target = EVIDENCE / language
    result = subprocess.run(['gh', 'api', f'repos/{repo}/commits/main'], capture_output=True, check=True)
    (target / 'commit.json').write_bytes(result.stdout)
    sha = json.loads(result.stdout)['sha']
    with (target / 'source.tar.gz').open('wb') as stream:
        subprocess.run(['gh', 'api', f'repos/{repo}/tarball/{sha}'], stdout=stream, check=True)
    extracted = EXTRACTED / language
    extracted.mkdir(parents=True, exist_ok=True)
    with tarfile.open(target / 'source.tar.gz') as archive:
        archive.extractall(extracted, filter='data')
    print(language, sha, (target / 'source.tar.gz').stat().st_size, flush=True)
