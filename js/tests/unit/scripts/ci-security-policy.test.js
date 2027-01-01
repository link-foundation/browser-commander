import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';

const workflows = new URL('../../../../.github/workflows/', import.meta.url);
const load = (name) => parse(readFileSync(new URL(name, workflows), 'utf8'));
const syncOnly =
  "${{ github.event_name == 'pull_request' && github.event.action == 'synchronize' }}";

test('all check workflows preserve full review/manual runs and use reproducible runners', () => {
  for (const name of readdirSync(workflows).filter((file) =>
    file.endsWith('.yml')
  )) {
    const workflow = load(name);
    if (workflow.on.pull_request) {
      assert.ok(
        workflow.on.pull_request.types.includes('ready_for_review'),
        name
      );
    }
    for (const [id, job] of Object.entries(workflow.jobs)) {
      const retainsCredential = (job.steps ?? []).some(
        (step) => String(step?.with?.['persist-credentials']) === 'true'
      );
      if (job.concurrency.group.startsWith('main-writer-')) {
        assert.equal(
          job.concurrency['cancel-in-progress'],
          false,
          `${name}/${id}`
        );
      } else if (
        job.concurrency['cancel-in-progress'] === false &&
        !retainsCredential
      ) {
        // A non-cancellable job that keeps no checkout credential may run in
        // its own run-scoped group: duplicate events queue behind each other
        // instead of cancelling the event they inspect (rerun-unacquired.yml,
        // issue #218). Cancelling would drop the event that carries the run
        // ID, so the group must name the run.
        assert.match(
          job.concurrency.group,
          /github\.event\.workflow_run\.id|github\.run_id/,
          `${name}/${id}`
        );
      } else {
        assert.equal(
          job.concurrency['cancel-in-progress'],
          syncOnly,
          `${name}/${id}`
        );
        assert.match(job.concurrency.group, /github\.sha/);
        assert.match(job.concurrency.group, /github\.run_id/);
      }
      assert.doesNotMatch(
        JSON.stringify(job['runs-on']),
        /(?:ubuntu|macos|windows)-latest/
      );
      assert.doesNotMatch(
        JSON.stringify(job.strategy?.matrix || {}),
        /(?:ubuntu|macos|windows)-latest/
      );
    }
  }
});

test('all language dispatches and planners have usable defaults and full push evidence', () => {
  for (const name of ['js.yml', 'python.yml', 'rust.yml']) {
    const workflow = load(name);
    assert.equal(
      workflow.on.workflow_dispatch.inputs.bump_type.default,
      'patch'
    );
    const planner = workflow.jobs['detect-changes'];
    assert.equal(planner.permissions.actions, 'read');
    assert.ok(planner.steps.some((step) => step.env?.GH_TOKEN));
    assert.equal(workflow.on.push.paths, undefined);
    assert.equal(workflow.on.pull_request.paths, undefined);
    assert.equal(planner.steps[0].with['fetch-depth'], 0);
    assert.ok(
      planner.steps.some(
        (step) => step.uses === './.github/actions/plan-checks'
      )
    );
  }
});

test('all native Safari suites share one required macOS runner', () => {
  const { jobs } = load('safari.yml');
  const smoke = jobs.smoke;
  assert.equal(smoke['runs-on'], 'macos-26');
  assert.equal(smoke.strategy?.matrix, undefined);
  assert.equal(smoke.env.RUN_SAFARI_E2E, 'true');
  assert.deepEqual(jobs['pipeline-status'].needs, ['detect-changes', 'smoke']);

  const suites = [
    ['js', 'tests/e2e/safari.e2e.test.js'],
    ['python', 'tests/e2e/test_safari.py'],
    ['rust', 'safari_local_page_smoke'],
  ];
  const reset = 'bash scripts/reset-safari-ci.sh';
  for (const [index, [directory, target]] of suites.entries()) {
    const position = smoke.steps.findIndex((step) =>
      step.run?.includes(target)
    );
    const step = smoke.steps[position];
    assert.ok(step, target);
    assert.equal(step['working-directory'], directory);
    assert.match(step.if, new RegExp(`'safari-${directory}'`));
    assert.equal(step['continue-on-error'], undefined);
    if (index < suites.length - 1) {
      assert.equal(smoke.steps[position + 1]?.run, reset);
    }
  }
});

test('security requires validated SARIF and raw verified artifact extraction', () => {
  const security = load('security.yml');
  const codeql = security.jobs.codeql;
  assert.equal(codeql.env.CODEQL_ACTION_DIFF_INFORMED_QUERIES, 'false');
  assert.equal(
    codeql.steps.find((step) => step.uses?.includes('codeql-action/init')).with[
      'trap-caching'
    ],
    false
  );
  assert.ok(
    codeql.steps.some((step) => step.run?.includes('check-codeql-results.mjs'))
  );
  assert.equal(
    codeql.steps.find((step) => step.uses?.includes('codeql-action/analyze'))
      .with['wait-for-processing'],
    true
  );
  const gate = codeql.steps.find((step) =>
    step.run?.includes('check-codeql-results.mjs')
  );
  assert.ok(gate.run.includes('--reviewed-dismissals'));
  assert.equal(gate.env.SARIF_ID, '${{ steps.analyze.outputs.sarif-id }}');
  assert.ok(
    codeql.steps.some(
      (step) =>
        step.id === 'analyze' && step.uses?.includes('codeql-action/analyze')
    )
  );
  assert.ok(gate.env.GH_TOKEN);
  assert.ok(
    gate.env.CODEQL_ANALYSIS_CATEGORY.includes('${{ matrix.language }}')
  );
  assert.match(security.jobs['dependency-review'].if, /'dependency-review'/);
  assert.ok(
    security.jobs['dependency-review'].steps.some((step) =>
      step.env?.REQUIRE_GRAPH.includes("github.event_name != 'pull_request'")
    )
  );
  const python = load('python.yml');
  const downloads = Object.values(python.jobs)
    .flatMap((job) => job.steps || [])
    .filter((step) => step.uses?.includes('download-artifact'));
  assert.ok(downloads.length);
  for (const step of downloads) {
    assert.equal(step.with['skip-decompress'], true);
    assert.equal(step.with['digest-mismatch'], 'error');
    assert.equal(step.env.NODE_OPTIONS, '--throw-deprecation');
  }
});

test('security, release and packed-consumer audits reject every vulnerability severity', () => {
  const consumer = readFileSync(
    new URL(
      '../../../../experiments/issue-164/audit-consumer.sh',
      import.meta.url
    ),
    'utf8'
  );
  for (const source of [
    readFileSync(
      new URL('../../../../scripts/audit-npm-locks.sh', import.meta.url),
      'utf8'
    ),
    consumer,
  ]) {
    const thresholds = [...source.matchAll(/--audit-level=(\w+)/g)].map(
      (match) => match[1]
    );
    assert.ok(thresholds.length, 'the audit must remain present');
    assert.deepEqual([...new Set(thresholds)], ['low']);
  }
  for (const name of ['security.yml', 'js.yml']) {
    assert.ok(
      JSON.stringify(load(name)).includes('bash ../scripts/audit-npm-locks.sh'),
      name
    );
  }
  for (const name of ['security.yml', 'rust.yml']) {
    assert.ok(
      JSON.stringify(load(name)).includes(
        'bash ../scripts/audit-cargo-locks.sh'
      ),
      name
    );
  }
});

test('fresh consumer audits have no PR override or advisory exception', () => {
  const script = readFileSync(
    new URL(
      '../../../../experiments/issue-164/audit-consumer.sh',
      import.meta.url
    ),
    'utf8'
  );
  assert.doesNotMatch(
    script,
    /GITHUB_EVENT_NAME|GHSA-|\.overrides|npm pack --ignore-scripts/
  );
  for (const [file, job] of [
    ['security.yml', 'npm-audit'],
    ['js.yml', 'release-preflight'],
  ]) {
    const commands = load(file)
      .jobs[job].steps.map((step) => step.run)
      .join('\n');
    assert.match(
      commands,
      /npm ci --ignore-scripts[\s\S]+issue-164\/audit-consumer\.sh/
    );
  }
});

test('both profile jobs require a successful isolated Firefox startup before WebDriver', () => {
  const { jobs } = load('parity.yml');
  for (const id of ['persistent-profile', 'rust-persistent-profile']) {
    const steps = jobs[id].steps;
    const setup = steps.findIndex(
      (step) => step.run === 'bash scripts/prepare-firefox.sh'
    );
    const suite = steps.findIndex((step) =>
      step.run?.includes('run-with-budget-warning.sh')
    );
    assert.ok(setup >= 0 && suite > setup, id);
    assert.equal(steps[setup]['working-directory'], '.');
    assert.equal(steps[setup]['continue-on-error'], undefined);
    assert.equal(steps[setup].if, undefined);
  }
});
