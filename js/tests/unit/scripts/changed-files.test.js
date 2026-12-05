import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  mkdirSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(
  new URL('../../../../scripts/changed-files.mjs', import.meta.url)
);

const fixtureGit =
  (dir, env = process.env) =>
  (...args) =>
    execFileSync('git', ['-c', 'core.autocrlf=false', ...args], {
      cwd: dir,
      encoding: 'utf8',
      env,
    }).trim();

test('planner inventories both sides of source renames into excluded documentation', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-rename-'));
  // Reproduce Windows' inherited conversion policy; make warnings fatal.
  const git = fixtureGit(dir, {
    ...process.env,
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'core.autocrlf',
    GIT_CONFIG_VALUE_0: 'true',
    GIT_CONFIG_KEY_1: 'core.safecrlf',
    GIT_CONFIG_VALUE_1: 'true',
  });
  const commit = () =>
    git(
      '-c',
      'user.name=CI test',
      '-c',
      'user.email=ci@example.com',
      'commit',
      '-qm',
      'fixture'
    );
  try {
    git('init', '-q', '--initial-branch=main');
    git('config', 'diff.renames', 'true');
    writeFileSync(join(dir, 'source.js'), 'export const value = 1;\n');
    git('add', '.');
    commit();
    const before = git('rev-parse', 'HEAD');
    mkdirSync(join(dir, 'docs'));
    git('mv', 'source.js', 'docs/moved.md');
    commit();
    const after = git('rev-parse', 'HEAD');
    const event = join(dir, 'event.json');
    writeFileSync(
      event,
      JSON.stringify({
        before,
        after,
        pull_request: { base: { sha: before }, head: { sha: after } },
      })
    );
    for (const name of ['push', 'pull_request']) {
      const result = spawnSync(process.execPath, [helper], {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...process.env,
          GH_TOKEN: '',
          GITHUB_EVENT_NAME: name,
          GITHUB_EVENT_PATH: event,
          GITHUB_BASE_SHA: '',
          GITHUB_HEAD_SHA: '',
        },
      });
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), [
        'docs/moved.md',
        'source.js',
      ]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('planner includes every push commit, preserves file names, and widens past failed pushes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-diff-'));
  const git = fixtureGit(dir);
  const commit = (file) => {
    writeFileSync(join(dir, file), 'test');
    git('add', '--', file);
    git(
      '-c',
      'user.name=CI test',
      '-c',
      'user.email=ci@example.com',
      'commit',
      '-qm',
      file
    );
    return git('rev-parse', 'HEAD');
  };
  try {
    git('init', '-q', '--initial-branch=main');
    const first = commit('first.js');
    const before = commit('second.py');
    const unusualName = process.platform === 'win32' ? 'a b.rs' : 'a\nb.rs';
    const head = commit(unusualName);
    const event = join(dir, 'event.json');
    writeFileSync(event, JSON.stringify({ before: first, after: head }));
    const check = (extra = {}) => {
      const result = spawnSync(process.execPath, [helper], {
        cwd: dir,
        env: {
          ...process.env,
          GH_TOKEN: '',
          GITHUB_EVENT_NAME: 'push',
          GITHUB_EVENT_PATH: event,
          ...extra,
        },
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stderr);
      return { files: JSON.parse(result.stdout), result };
    };
    assert.deepEqual(check().files, [unusualName, 'second.py']);
    writeFileSync(event, JSON.stringify({ before, after: head }));
    mkdirSync(join(dir, 'bin'));
    if (process.platform !== 'win32') {
      const apiEnv = {
        PATH: `${dir}/bin:${process.env.PATH}`,
        GH_TOKEN: 'test',
        GITHUB_REPOSITORY: 'owner/repo',
        GITHUB_WORKFLOW_REF:
          'owner/repo/.github/workflows/js.yml@refs/heads/main',
        GITHUB_REF_NAME: 'main',
      };
      writeFileSync(
        join(dir, 'bin/gh'),
        `#!/bin/sh\nprintf '%s' '[{"workflow_runs":[{"head_sha":"${first}","head_branch":"main"}]}]'\n`,
        { mode: 0o755 }
      );
      assert.deepEqual(check(apiEnv).files, [unusualName, 'second.py']);
      for (const command of [
        `printf '%s' '[{"workflow_runs":[]}]'`,
        'echo "service unavailable" >&2; exit 1',
      ]) {
        writeFileSync(join(dir, 'bin/gh'), `#!/bin/sh\n${command}\n`, {
          mode: 0o755,
        });
        assert.deepEqual(check(apiEnv).files, [
          unusualName,
          'first.js',
          'second.py',
        ]);
      }
    }
    const debug = check({ CI_SCRIPTS_DEBUG: '1' });
    assert.match(debug.result.stderr, /CI comparison/);
    writeFileSync(
      event,
      JSON.stringify({ before: '0'.repeat(40), after: head })
    );
    const fallback = check();
    assert.deepEqual(fallback.files, [unusualName, 'first.js', 'second.py']);
    assert.match(fallback.result.stderr, /entire tracked tree/);
    writeFileSync(
      event,
      JSON.stringify({ before: 'f'.repeat(40), after: head })
    );
    assert.deepEqual(check().files, [unusualName, 'first.js', 'second.py']);
    writeFileSync(
      event,
      JSON.stringify({
        pull_request: { base: { sha: first }, head: { sha: head } },
      })
    );
    assert.deepEqual(check({ GITHUB_EVENT_NAME: 'pull_request' }).files, [
      unusualName,
      'second.py',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('all language planners consume the shared inventory and lock/shared inputs', () => {
  const root = new URL('../../../../', import.meta.url);
  const js = readFileSync(
    new URL('scripts/detect-code-changes.mjs', root),
    'utf8'
  );
  const py = readFileSync(
    new URL('python/scripts/detect_code_changes.py', root),
    'utf8'
  );
  assert.match(js, /getChangedFiles/);
  assert.match(js, /rust\/Cargo\.lock/);
  assert.match(js, /js\/package-lock\.json/);
  assert.match(py, /changed-files\.mjs/);
  assert.match(py, /startswith\("scripts\/"\)/);
});
