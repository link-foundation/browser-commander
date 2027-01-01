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

const fixtureGit = (dir, env = process.env) => {
  const git = (...args) =>
    execFileSync('git', ['-c', 'core.autocrlf=false', ...args], {
      cwd: dir,
      encoding: 'utf8',
      env,
    }).trim();
  git('init', '-q', '--initial-branch=main');
  return git;
};

const fixtureCommit =
  (dir, git) =>
  (file, content = 'test') => {
    writeFileSync(join(dir, file), content);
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
  const commit = fixtureCommit(dir, git);
  try {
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

test(
  'PR synchronization reuses green inputs and retains unverified changes',
  {
    skip: process.platform === 'win32',
  },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'ci-job-scopes-'));
    const eventPath = join(dir, 'event.json');
    const outputPath = join(dir, 'output');
    const apiPath = join(dir, 'api');
    const script = fileURLToPath(
      new URL('../../../../scripts/plan-ci.mjs', import.meta.url)
    );
    const git = fixtureGit(dir);
    const commit = fixtureCommit(dir, git);
    try {
      const base = commit('.gitkeep', 'base');
      git('update-ref', 'refs/remotes/origin/main', base);
      git('switch', '-qc', 'feature');
      mkdirSync(join(dir, 'rust', 'src'), { recursive: true });
      const green = commit('rust/src/lib.rs', 'verified change');
      const next = commit('rust/src/lib.rs', 'pending or failed change');
      const withLog = commit('.gitkeep', 'placeholder edit');
      writeFileSync(
        join(dir, 'gh'),
        `#!/bin/sh
case "$2" in
  */jobs\\?*) cat "$TEST_API/jobs" ;;
  */runs\\?*) cat "$TEST_API/runs" ;;
  *) exit 2 ;;
esac
`,
        { mode: 0o755 }
      );
      mkdirSync(apiPath);
      const run = (sha, conclusion) => ({
        id: 1,
        head_sha: sha,
        conclusion,
        pull_requests: [{ number: 12 }],
        head_repository: { full_name: 'owner/repo' },
      });
      const verify = (before, runs, baseRecord = base) => {
        writeFileSync(
          eventPath,
          JSON.stringify({
            action: 'synchronize',
            before,
            pull_request: {
              number: 12,
              base: { ref: 'main', sha: base },
              head: {
                sha: withLog,
                ref: 'feature',
                repo: { full_name: 'owner/repo' },
              },
            },
          })
        );
        writeFileSync(
          join(apiPath, 'runs'),
          JSON.stringify({ workflow_runs: runs })
        );
        writeFileSync(
          join(apiPath, 'jobs'),
          JSON.stringify({
            jobs: [
              {
                name: 'Detect Changes',
                steps: [
                  {
                    name: `Record PR base ${baseRecord}`,
                    conclusion: 'success',
                  },
                ],
              },
            ],
          })
        );
        writeFileSync(outputPath, '');
        const stdout = execFileSync(process.execPath, [script, 'safari'], {
          encoding: 'utf8',
          cwd: dir,
          env: {
            ...process.env,
            PATH: `${dir}:${process.env.PATH}`,
            TEST_API: apiPath,
            GITHUB_EVENT_NAME: 'pull_request',
            GITHUB_EVENT_PATH: eventPath,
            GITHUB_OUTPUT: outputPath,
            GITHUB_REPOSITORY: 'owner/repo',
            GITHUB_BASE_SHA: '',
            GITHUB_HEAD_SHA: '',
            GH_TOKEN: 'test',
          },
        });
        const jobs = JSON.parse(
          readFileSync(outputPath, 'utf8').split('\n')[0].slice('jobs='.length)
        );
        return { jobs, stdout };
      };
      const reused = verify(next, [run(next, 'success')]);
      assert.deepEqual(reused.jobs, [], reused.stdout);
      assert.deepEqual(
        verify(next, [run(next, 'failure'), run(green, 'success')]).jobs,
        ['safari-rust']
      );
      assert.deepEqual(
        verify(next, [run(next, 'success')], 'unavailable').jobs,
        ['safari-rust']
      );
      assert.deepEqual(verify(next, []).jobs, ['safari-rust']);
      git('update-ref', 'refs/remotes/origin/main', green);
      assert.deepEqual(verify(next, [run(next, 'success')]).jobs, [
        'safari-rust',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
);

for (const language of ['python', 'rust']) {
  test(`${language} requires a new fragment even with another release pending`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'ci-fragment-'));
    const git = fixtureGit(dir);
    const commit = fixtureCommit(dir, git);
    const script = fileURLToPath(
      new URL(
        '../../../../scripts/check-changelog-fragment.mjs',
        import.meta.url
      )
    );
    const check = () =>
      spawnSync(process.execPath, [script, language], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, GITHUB_BASE_REF: 'main' },
      });
    try {
      const notes = `${language}/changelog.d`;
      mkdirSync(join(dir, notes), { recursive: true });
      mkdirSync(join(dir, language, 'src'));
      git(
        'update-ref',
        'refs/remotes/origin/main',
        commit(`${notes}/old.md`, 'Previous fix')
      );
      commit('docs.md');
      assert.equal(check().status, 0);
      commit(`${language}/src/file`);
      assert.match(check().stderr, /Add a new changelog fragment/);
      git('mv', `${notes}/old.md`, `${notes}/renamed.md`);
      commit(`${notes}/README.md`);
      commit(`${notes}/empty.md`, ' ');
      assert.equal(check().status, 1);
      commit(`${notes}/new.md`, 'Current fix');
      assert.equal(check().status, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
