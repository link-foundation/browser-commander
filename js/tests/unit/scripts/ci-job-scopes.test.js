import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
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
