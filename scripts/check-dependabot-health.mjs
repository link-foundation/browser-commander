// Based on the Python and C++ templates. A green updater can still defer a
// whole group indefinitely while a previous Dependabot PR remains open.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export function stuckPulls(pulls, now = Date.now()) {
  const stuck = [];
  for (const pull of pulls) {
    if (pull.state !== 'open' || pull.user?.login !== 'dependabot[bot]') {
      continue;
    }
    const age = (now - Date.parse(pull.created_at)) / 86_400_000;
    const banners =
      (pull.body ?? '').split('Dependabot is rebasing this PR').length - 1;
    if (!Number.isFinite(age) || !Number.isSafeInteger(pull.number)) {
      throw new Error('Invalid Dependabot pull request metadata');
    }
    if (age > 14 || banners > 2) {
      stuck.push(
        `#${pull.number} open for ${age.toFixed(2)} days with ${banners} rebase banners`
      );
    }
  }
  return stuck;
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const pages = execFileSync(
    'gh',
    [
      'api',
      '--paginate',
      '--slurp',
      'repos/{owner}/{repo}/pulls?state=open&per_page=100',
    ],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  );
  const stuck = stuckPulls(JSON.parse(pages).flat());
  for (const message of stuck) {
    console.error(
      `::error::Review and merge, rebase or close Dependabot PR ${message}`
    );
  }
  process.exitCode = stuck.length ? 1 : 0;
}
