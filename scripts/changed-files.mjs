#!/usr/bin/env node
// Shared by the JavaScript, Rust and Python CI planners. Failed Git reads must
// never look like an empty diff. NUL records preserve unusual file names.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { debugWith } from './debug-print.mjs';
const debug = (...parts) => debugWith({ log: console.error }, ...parts);

export const git = (args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const records = (output) => output.split('\0').filter(Boolean);
export const isSha = (value) => /^[a-f0-9]{40,64}$/i.test(value ?? '');

function pushBase(before, env) {
  if (!env.GH_TOKEN || !env.GITHUB_REPOSITORY || !env.GITHUB_WORKFLOW_REF) {
    return before;
  }
  try {
    const workflow = env.GITHUB_WORKFLOW_REF.split('@')[0].split('/').at(-1);
    const runs = JSON.parse(
      execFileSync(
        'gh',
        [
          'api',
          `repos/${env.GITHUB_REPOSITORY}/actions/workflows/${workflow}/runs?branch=${encodeURIComponent(env.GITHUB_REF_NAME)}&event=push&status=success&per_page=100`,
          '--paginate',
          '--slurp',
        ],
        { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
      )
    ).flatMap((page) => page.workflow_runs);
    for (const run of runs) {
      if (!isSha(run.head_sha) || run.head_branch !== env.GITHUB_REF_NAME) {
        continue;
      }
      try {
        git(['merge-base', '--is-ancestor', run.head_sha, before]);
        return run.head_sha;
      } catch {
        // A successful run on a different history cannot establish this base.
      }
    }
  } catch (error) {
    debug('Cannot establish last green push', error.message);
    throw new Error('Last successful workflow push is unavailable', {
      cause: error,
    });
  }
  throw new Error(
    'No successful ancestor push establishes a safe comparison base'
  );
}

export function diffFiles(base, head) {
  // Include both paths of a rename so a source moved into an excluded
  // directory still triggers checks for the deleted source path.
  return records(
    git(['diff', '--no-renames', '--name-only', '-z', base, head, '--'])
  );
}

export function getChangedFiles(
  env = process.env,
  { fallbackToTree = true } = {}
) {
  try {
    const event = env.GITHUB_EVENT_PATH
      ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))
      : {};
    let base;
    let head;
    if (env.GITHUB_EVENT_NAME === 'pull_request') {
      base = env.GITHUB_BASE_SHA || event.pull_request?.base?.sha;
      head = env.GITHUB_HEAD_SHA || event.pull_request?.head?.sha;
      if (!isSha(base) || !isSha(head)) {
        throw new Error('Missing PR comparison SHAs');
      }
      base = git(['merge-base', base, head]).trim();
    } else if (env.GITHUB_EVENT_NAME === 'push') {
      base = event.before || env.GITHUB_BEFORE_SHA;
      head = event.after || env.GITHUB_SHA;
      if (!isSha(base) || /^0+$/.test(base) || !isSha(head)) {
        throw new Error('Missing push range, or initial push');
      }
      base = pushBase(base, env);
    } else {
      base = 'HEAD^';
      head = 'HEAD';
    }
    debug('CI comparison', { base, head });
    return diffFiles(base, head);
  } catch (error) {
    if (!fallbackToTree) {
      console.error(
        `::notice::CI diff unavailable; selecting all applicable jobs (${JSON.stringify(error.message)}).`
      );
      return null;
    }
    // Unknown comparisons schedule all applicable checks, including on an
    // initial commit or a shallow checkout. An unreadable tree still fails.
    console.error(
      `CI diff unavailable; checking the entire tracked tree: ${JSON.stringify(error.message)}`
    );
    return records(
      git(['ls-tree', '--full-tree', '--name-only', '-rz', 'HEAD'])
    );
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  console.log(JSON.stringify(getChangedFiles()));
}
