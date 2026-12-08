import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { selectJobs } from '../../../../scripts/ci-job-scopes.mjs';

const workflows = new URL('../../../../.github/workflows/', import.meta.url);
const workflowNames = readdirSync(workflows)
  .filter((file) => file.endsWith('.yml'))
  .map((file) => file.slice(0, -4));
const prJobs = (workflow, ...files) =>
  selectJobs(workflow, files, 'pull_request');

test('development logs and placeholder-only edits select no checks across the repository', () => {
  const evidence = 'dev/log/issues/216/pulls/217/sessions/run/solve.log';
  for (const name of workflowNames) {
    assert.deepEqual(prJobs(name, evidence, '.gitkeep'), [], name);
    assert.deepEqual(selectJobs(name, [evidence], 'push'), [], name);
  }
});

test('docs, browser fixtures, locks, and helpers route to their consumers', () => {
  const markdown = 'docs/PUBLISHING.md';
  for (const name of [
    'js',
    'python',
    'rust',
    'parity',
    'safari',
    'security',
    'docs',
  ]) {
    assert.deepEqual(prJobs(name, markdown), [], name);
  }
  assert.deepEqual(prJobs('links', markdown), ['link-checker']);
  assert.ok(prJobs('quality', markdown).includes('validate-docs'));
  assert.deepEqual(prJobs('docs', 'js/README.md'), ['build-docs']);
  assert.deepEqual(prJobs('parity', 'js/examples/react-test-app/src/App.jsx'), [
    'fixture-suites',
  ]);
  assert.deepEqual(prJobs('parity', 'rust/tests/storage_state_smoke.rs'), [
    'storage-state',
  ]);
  assert.deepEqual(prJobs('safari', 'rust/Cargo.lock'), ['safari-rust']);
  assert.deepEqual(
    prJobs('safari', '.github/actions/setup-locked-python/action.yml'),
    ['safari-python']
  );
  assert.deepEqual(prJobs('security', 'rust/Cargo.lock'), [
    'codeql-rust',
    'dependency-review',
    'cargo-audit',
  ]);
  assert.ok(prJobs('security', 'js/src/index.js').includes('npm-audit'));
  assert.deepEqual(prJobs('safari', 'scripts/reset-safari-ci.sh'), [
    'safari-js',
    'safari-python',
    'safari-rust',
  ]);
  assert.deepEqual(
    prJobs('quality', '.gitkeep', 'js/README.md'),
    prJobs('quality', 'js/README.md')
  );
});

test('every workflow has a planner and uses its manual selections', () => {
  for (const name of workflowNames) {
    const { jobs, on } = parse(
      readFileSync(new URL(`${name}.yml`, workflows), 'utf8')
    );
    assert.equal(on.pull_request.paths, undefined, name);
    assert.ok(jobs['detect-changes']);
    const gate = jobs['pipeline-status'];
    assert.ok(gate.needs.includes('detect-changes'), name);
    assert.match(gate.if, /needs\.detect-changes\.result != 'success'/);
    for (const id of selectJobs(name, null, 'workflow_dispatch')) {
      if (id.startsWith('safari-') || id.startsWith('codeql-')) {
        continue;
      }
      assert.match(jobs[id].if, new RegExp(`'${id}'`), `${name}/${id}`);
    }
  }
  assert.deepEqual(selectJobs('quality', null, 'schedule'), ['secrets-scan']);
  assert.ok(
    selectJobs('security', null, 'schedule').includes('dependency-review')
  );
  assert.ok(selectJobs('rust', null, 'pull_request').includes('test'));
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
    const git = (...args) =>
      execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
    const commit = (file, content) => {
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
    try {
      git('init', '-q', '--initial-branch=main');
      const base = commit('.gitkeep', 'base');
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
              base: { sha: base },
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
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
);
