// The checkout contains the full history. Compare against the merge base so
// another PR's pending fragments cannot stand in for this PR's release notes.
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';

const language = process.argv[2];
const sources = {
  python: /^python\/(?:src|tests|scripts)\//,
  rust: /^rust\/(?:(?:src|tests)\/|Cargo\.toml$)/,
};
if (!Object.hasOwn(sources, language) || !process.env.GITHUB_BASE_REF) {
  throw new Error('Expected python or rust and GITHUB_BASE_REF');
}

function changed(...options) {
  return execFileSync(
    'git',
    [
      'diff',
      '-z',
      '--name-only',
      ...options,
      `origin/${process.env.GITHUB_BASE_REF}...HEAD`,
      '--',
    ],
    { encoding: 'utf8' }
  ).split('\0');
}

function newFragment(path) {
  const prefix = `${language}/changelog.d/`;
  if (!path.startsWith(prefix)) {
    return false;
  }
  const name = path.slice(prefix.length);
  return (
    name !== 'README.md' &&
    /^[^/]+\.md$/.test(name) &&
    lstatSync(path).isFile() &&
    readFileSync(path, 'utf8').trim().length > 0
  );
}

// Count both sides of a source rename. Moving a pending fragment unchanged
// is not a new entry, even when Git's user-level rename detection is off.
if (
  changed('--no-renames').some((path) => sources[language].test(path)) &&
  !changed('--find-renames=100%', '--diff-filter=A').some(newFragment)
) {
  console.error(
    `::error::Add a new changelog fragment for this PR in ${language}/changelog.d/ (see its README.md).`
  );
  process.exitCode = 1;
}
