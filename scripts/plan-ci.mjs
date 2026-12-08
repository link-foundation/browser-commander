#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { diffFiles, getChangedFiles, git, isSha } from './changed-files.mjs';
import { selectJobs } from './ci-job-scopes.mjs';

const env = process.env;
const eventName = env.GITHUB_EVENT_NAME;
const workflow = process.argv[2];
const gh = (endpoint) =>
  JSON.parse(execFileSync('gh', ['api', endpoint], { encoding: 'utf8' }));
const stepPrefix = 'Record PR base ';
const findReleaseNotes = /\/(?:\.changeset|changelog\.d)\//;
const languageJobs = new Map([
  ['codeql-js', 'javascript-typescript'],
  ['codeql-python', 'python'],
  ['codeql-rust', 'rust'],
  ['codeql-actions', 'actions'],
]);

function verifiedPullRequestDiff(event) {
  const pr = event.pull_request;
  if (event.action !== 'synchronize' || !env.GH_TOKEN || !pr?.head?.repo) {
    return null;
  }
  const head = pr.head.sha;
  try {
    // Language jobs also merge the live base before running. Reuse an
    // event's result only while the base remained the same.
    const liveBase = git([
      'rev-parse',
      '--verify',
      `refs/remotes/origin/${pr.base.ref}`,
    ]).trim();
    if (pr.base.sha !== liveBase) {
      return null;
    }
    const runs = gh(
      `repos/${env.GITHUB_REPOSITORY}/actions/workflows/${workflow}.yml/runs?branch=${encodeURIComponent(pr.head.ref)}&event=pull_request&status=success&per_page=30`
    ).workflow_runs;
    for (const run of runs) {
      if (
        run.conclusion !== 'success' ||
        run.head_sha === head ||
        !isSha(run.head_sha) ||
        !run.pull_requests?.some(({ number }) => number === pr.number) ||
        run.head_repository?.full_name !== pr.head.repo.full_name
      ) {
        continue;
      }
      try {
        git(['merge-base', '--is-ancestor', run.head_sha, head]);
      } catch {
        continue;
      }
      // The workflow-runs API includes a mutable PR object. The completed
      // planner step stores the base SHA actually supplied to that run.
      const jobs = gh(
        `repos/${env.GITHUB_REPOSITORY}/actions/runs/${run.id}/jobs?per_page=100`
      ).jobs;
      const baseStep = jobs
        .find(({ name }) => name === 'Detect Changes')
        ?.steps.find(
          ({ name, conclusion }) =>
            name.startsWith(stepPrefix) && conclusion === 'success'
        );
      const testedBase = baseStep?.name.slice(stepPrefix.length);
      if (testedBase !== liveBase) {
        return null;
      }
      const testedTree = git([
        'merge-tree',
        '--write-tree',
        testedBase,
        run.head_sha,
      ]).trim();
      const currentTree = git([
        'merge-tree',
        '--write-tree',
        pr.base.sha,
        head,
      ]).trim();
      console.log(
        `Using successful ${workflow} run ${run.id} at ${run.head_sha}.`
      );
      return diffFiles(testedTree, currentTree);
    }
  } catch (error) {
    console.log(
      `Prior CI result unavailable: ${JSON.stringify(error.message)}`
    );
  }
  return null;
}

function plan() {
  if (eventName === 'workflow_dispatch' || eventName === 'schedule') {
    return { jobs: selectJobs(workflow, null, eventName), base: '' };
  }
  const files = getChangedFiles(env, { fallbackToTree: false });
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const base =
    eventName === 'pull_request' && isSha(event.pull_request?.base?.sha)
      ? event.pull_request.base.sha
      : '';
  const fullJobs = selectJobs(workflow, files, eventName);
  if (!base || !files || fullJobs.length === 0) {
    return { jobs: fullJobs, base };
  }
  const verifiedDiff = verifiedPullRequestDiff(event);
  const selected = verifiedDiff
    ? selectJobs(workflow, verifiedDiff, eventName)
    : fullJobs;
  const codeJobs = selectJobs(
    workflow,
    files.filter((file) => !findReleaseNotes.test(file)),
    eventName
  );
  return {
    jobs: selected.filter(
      (job) =>
        !['changeset-check', 'changelog'].includes(job) ||
        codeJobs.includes(job)
    ),
    base,
  };
}

const { jobs, base } = plan();
const codeqlLanguages = jobs
  .filter((job) => languageJobs.has(job))
  .map((job) => languageJobs.get(job));
const output = `jobs=${JSON.stringify(jobs)}\ncodeql-languages=${JSON.stringify(codeqlLanguages)}\npr-base=${base}\n`;
appendFileSync(env.GITHUB_OUTPUT, output);
if (jobs.length === 0) {
  console.log('::notice::No inputs changed for checks in this workflow.');
} else {
  console.log(`Selected checks: ${jobs.join(', ')}`);
}
