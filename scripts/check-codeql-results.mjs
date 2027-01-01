#!/usr/bin/env node
// Analyze/upload success establishes delivery, not the absence of findings.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

// Keep every untrusted value on one log line, including paths and rule IDs.
const quote = (value) =>
  JSON.stringify(
    // JSON objects can shadow toString/valueOf with non-callable properties.
    // Serialize them directly so malformed fields cannot abort aggregation.
    value !== null && typeof value === 'object'
      ? JSON.stringify(value)
      : String(value ?? '?')
  );

function reportsIn(directory, problems) {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    problems.push(
      `Unreadable SARIF directory: ${quote(directory)}: ${quote(error.message)}`
    );
    return [];
  }
  return entries.flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) {
      problems.push(`Unexpected SARIF symlink: ${quote(file)}`);
      return [];
    }
    if (entry.isDirectory()) {
      return reportsIn(file, problems);
    }
    return entry.isFile() && entry.name.endsWith('.sarif') ? [file] : [];
  });
}

function describe(item) {
  const location = item.locations?.[0]?.physicalLocation;
  return `${quote(location?.artifactLocation?.uri)}:${quote(location?.region?.startLine)}: ${quote(
    item.message.text ?? item.message.markdown
  )}`;
}

function hasMessage(item) {
  return (
    typeof item?.message?.text === 'string' ||
    typeof item?.message?.markdown === 'string'
  );
}

// SARIF defaults an omitted notification level to warning. Even an otherwise
// successful invocation can contain extraction/configuration diagnostics.
function invocationDiagnostics(invocation, context, problems) {
  for (const field of [
    'toolExecutionNotifications',
    'toolConfigurationNotifications',
  ]) {
    if (!Object.hasOwn(invocation, field)) {
      continue;
    }
    if (!Array.isArray(invocation[field])) {
      problems.push(`Malformed SARIF notification array: ${context}, ${field}`);
      continue;
    }
    for (const [index, notification] of invocation[field].entries()) {
      if (
        !hasMessage(notification) ||
        (Object.hasOwn(notification, 'level') &&
          !['error', 'warning', 'note', 'none'].includes(notification.level))
      ) {
        problems.push(
          `Malformed SARIF notification: ${context}, ${field}, item ${index + 1}`
        );
        continue;
      }
      const level = notification.level ?? 'warning';
      if (level === 'note' || level === 'none') {
        continue;
      }
      problems.push(
        `Incomplete CodeQL analysis diagnostic: ${context}, ${field}: ` +
          `${quote(notification.descriptor?.id ?? notification.descriptor?.index)} (${quote(level)}) ${describe(notification)}`
      );
    }
  }
}

// SARIF has no repository review state. Resolve that state through GitHub only
// after analyze has finished processing this exact commit. Local suppressions,
// stale/default-branch results and accepted risks are not proof of a false positive.
const sameFields = (actual, expected) =>
  Object.entries(expected).every(([key, value]) => actual?.[key] === value);

function sameLocation(location, physical) {
  const region = physical?.region;
  return (
    typeof physical?.artifactLocation?.uri === 'string' &&
    [region?.startLine, region?.startColumn, region?.endColumn].every(
      Number.isInteger
    ) &&
    sameFields(location, {
      path: physical.artifactLocation.uri,
      start_line: region.startLine,
      end_line: region.endLine ?? region.startLine,
      start_column: region.startColumn,
      end_column: region.endColumn,
    })
  );
}

// CodeQL numbers every data-flow path in a result message, but the enumeration
// order is not a stable contract: GitHub re-orders the paths when it ingests a
// run into an alert instance, so the dismissed instance text can list the same
// flows in a different order than the SARIF of the same commit. Compare the
// flow lines as a sorted multiset so a reviewed dismissal still matches when
// only the enumeration order differs, while any added, removed or reworded flow
// still fails the match.
function sameMessageLines(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string') {
    return false;
  }
  const flows = (text) =>
    text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .sort();
  const actualFlows = flows(actual);
  const expectedFlows = flows(expected);
  return (
    actualFlows.length === expectedFlows.length &&
    actualFlows.every((line, index) => line === expectedFlows[index])
  );
}

function reviewedFalsePositive(result, run, review) {
  if (!review) {
    return undefined;
  }
  const physical = result.locations?.[0]?.physicalLocation;
  const message = (result.message.text ?? result.message.markdown).replace(
    /\[([^\]]*)\]\(\d+\)/g,
    '$1'
  );
  return review.alerts.find((alert) => {
    const instance = alert?.most_recent_instance;
    return (
      alert?.state === 'dismissed' &&
      ['false positive', 'used in tests'].includes(alert.dismissed_reason) &&
      typeof alert.dismissed_comment === 'string' &&
      alert.dismissed_comment.trim().length > 0 &&
      typeof alert.dismissed_by?.login === 'string' &&
      typeof alert.dismissed_at === 'string' &&
      alert.tool?.name === 'CodeQL' &&
      typeof run.tool.driver.semanticVersion === 'string' &&
      alert.tool.version === run.tool.driver.semanticVersion &&
      alert.rule?.id === result.ruleId &&
      instance?.state === 'dismissed' &&
      instance.ref === review.ref &&
      instance.commit_sha === review.sha &&
      instance.category === review.category &&
      sameMessageLines(instance.message?.text, message) &&
      sameLocation(instance.location, physical)
    );
  });
}

function resultDiagnostics(results, context, problems, run, review) {
  for (const [resultIndex, result] of (Array.isArray(results)
    ? results
    : []
  ).entries()) {
    if (typeof result?.ruleId !== 'string' || !hasMessage(result)) {
      problems.push(
        `Malformed SARIF result: ${context}, item ${resultIndex + 1}`
      );
      continue;
    }
    if (result.baselineState === 'absent') {
      continue;
    }
    const reviewed = reviewedFalsePositive(result, run, review);
    if (reviewed) {
      console.log(
        `Reviewed CodeQL false positive: ${quote(reviewed.html_url)}: ${quote(result.ruleId)} ${describe(result)}`
      );
      continue;
    }
    problems.push(
      `Unresolved CodeQL finding: ${context}: ${quote(result.ruleId)} ` +
        `(${quote(result.level ?? 'warning')}) ${describe(result)}`
    );
  }
}

function validateReview(review) {
  if (
    review &&
    (!Array.isArray(review.alerts) ||
      !review.ref ||
      !/^[a-f0-9]{40}$/.test(review.sha ?? '') ||
      !review.category)
  ) {
    throw new Error('Invalid CodeQL review evidence context');
  }
}

export function checkCodeqlResults(directory, review) {
  validateReview(review);
  const problems = [];
  const reports = reportsIn(directory, problems).sort();
  if (!reports.length) {
    problems.push(`No SARIF reports in ${quote(directory)}`);
  }
  for (const file of reports) {
    let data;
    try {
      data = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      problems.push(
        `Invalid SARIF report: ${quote(file)}: ${quote(error.message)}`
      );
      continue;
    }
    if (
      data?.version !== '2.1.0' ||
      !Array.isArray(data.runs) ||
      !data.runs.length
    ) {
      problems.push(`Invalid SARIF report: ${quote(file)}`);
      continue;
    }
    for (const [index, run] of data.runs.entries()) {
      const context = `${quote(file)}, run ${index + 1}`;
      if (
        run?.tool?.driver?.name !== 'CodeQL' ||
        !Array.isArray(run.results) ||
        !Array.isArray(run.invocations) ||
        !run.invocations.length
      ) {
        problems.push(`Missing or unsuccessful CodeQL analysis: ${context}`);
      }
      for (const [invocationIndex, invocation] of (Array.isArray(
        run?.invocations
      )
        ? run.invocations
        : []
      ).entries()) {
        const at = `${context}, invocation ${invocationIndex + 1}`;
        if (invocation?.executionSuccessful !== true) {
          problems.push(`Missing or unsuccessful CodeQL analysis: ${at}`);
        }
        if (invocation && typeof invocation === 'object') {
          invocationDiagnostics(invocation, at, problems);
        }
      }
      resultDiagnostics(run?.results, context, problems, run, review);
    }
  }
  if (problems.length) {
    throw new Error(
      `${problems.length} CodeQL gate problem(s):\n${problems.join('\n')}`
    );
  }
  return reports.length;
}

// Like the JS and Python template gates, check GitHub's processed record
// independently of the local SARIF and the upload action's exit status.
export function checkStoredAnalysis(records, id, sha, category) {
  if (
    !id ||
    !sha ||
    !category ||
    !Array.isArray(records) ||
    !records.length ||
    records.some(
      (row) =>
        row?.sarif_id !== id ||
        row.commit_sha !== sha ||
        row.category !== category ||
        !['', null].includes(row.error) ||
        row.warning
    )
  ) {
    throw new Error(
      `Missing, mismatched or unhealthy stored CodeQL analysis for ${id} at ${sha} (${category})`
    );
  }
}

function githubRows(endpoint) {
  const pages = JSON.parse(
    execFileSync('gh', ['api', '--paginate', '--slurp', endpoint], {
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    })
  );
  if (!Array.isArray(pages) || !pages.every(Array.isArray)) {
    throw new Error('Invalid GitHub CodeQL evidence response');
  }
  return pages.flat();
}

function githubReviews() {
  const {
    GITHUB_REPOSITORY,
    GITHUB_REF,
    GITHUB_SHA,
    CODEQL_ANALYSIS_CATEGORY,
    SARIF_ID,
  } = process.env;
  if (!/^[\w.-]+\/[\w.-]+$/.test(GITHUB_REPOSITORY ?? '') || !GITHUB_REF) {
    throw new Error('Missing GitHub repository/ref for CodeQL review evidence');
  }
  if (!SARIF_ID) {
    throw new Error('Missing CodeQL upload ID');
  }
  const api = `repos/${GITHUB_REPOSITORY}/code-scanning`;
  checkStoredAnalysis(
    githubRows(
      `${api}/analyses?sarif_id=${encodeURIComponent(SARIF_ID)}&per_page=100`
    ),
    SARIF_ID,
    GITHUB_SHA,
    CODEQL_ANALYSIS_CATEGORY
  );
  return {
    alerts: githubRows(
      `${api}/alerts?ref=${encodeURIComponent(GITHUB_REF)}&state=dismissed&per_page=100`
    ),
    ref: GITHUB_REF,
    sha: GITHUB_SHA,
    category: CODEQL_ANALYSIS_CATEGORY,
  };
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  try {
    const review = process.argv.includes('--reviewed-dismissals')
      ? githubReviews()
      : undefined;
    console.log(
      `CodeQL gate: ${checkCodeqlResults(process.argv[2] ?? 'codeql-results', review)} report(s), no unresolved findings`
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
