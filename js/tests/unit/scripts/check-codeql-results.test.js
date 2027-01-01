import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  checkCodeqlResults,
  checkStoredAnalysis,
} from '../../../../scripts/check-codeql-results.mjs';

test('stored analysis must match this upload, commit and matrix entry', () => {
  const record = {
    sarif_id: 'abc',
    commit_sha: '123',
    category: 'js',
    error: '',
    warning: '',
  };
  const verify = (rows) => checkStoredAnalysis(rows, 'abc', '123', 'js');
  verify([record]);
  for (const rows of [
    [],
    [null],
    ...Object.keys(record).map((key) => [
      record,
      { ...record, [key]: 'other' },
    ]),
  ]) {
    assert.throws(() => verify(rows), /stored CodeQL analysis/);
  }
});

const cli = new URL(
  '../../../../scripts/check-codeql-results.mjs',
  import.meta.url
);
const run = (results = []) => ({
  tool: { driver: { name: 'CodeQL' } },
  invocations: [{ executionSuccessful: true }],
  results,
});
const sarif = (...runs) => ({ version: '2.1.0', runs });

// Shared scaffolding for the dismissal tests: a SARIF finding and the GitHub
// alert instance that matches it on the current merge commit.
const findingAt = (ruleId, text, uri, region) => ({
  ruleId,
  message: { text },
  locations: [{ physicalLocation: { artifactLocation: { uri }, region } }],
});
const dismissedContext = ({
  number,
  ruleId,
  ref,
  category,
  comment,
  dismissedAt,
  instanceText,
  location,
}) => ({
  ref,
  sha: 'a'.repeat(40),
  category,
  alerts: [
    {
      number,
      state: 'dismissed',
      tool: { name: 'CodeQL', version: '2.27.6' },
      rule: { id: ruleId },
      dismissed_reason: 'false positive',
      dismissed_comment: comment,
      dismissed_by: { login: 'reviewer' },
      dismissed_at: dismissedAt,
      html_url: `https://github.com/owner/repo/security/code-scanning/${number}`,
      most_recent_instance: {
        state: 'dismissed',
        ref,
        commit_sha: 'a'.repeat(40),
        category,
        message: { text: instanceText },
        location,
      },
    },
  ],
});

test('only an exact current-commit GitHub-reviewed false positive is accepted', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codeql-reviewed-'));
  const finding = findingAt(
    'rust/legacy-format',
    'Read [legacy data](1).',
    'src/legacy.rs',
    { startLine: 10, startColumn: 3, endColumn: 8 }
  );
  const report = run([finding]);
  report.tool.driver.semanticVersion = '2.27.6';
  const context = dismissedContext({
    number: 12,
    ruleId: finding.ruleId,
    ref: 'refs/pull/199/merge',
    category: 'language:rust',
    comment: 'Existing format is only decrypted; changing it breaks migration.',
    dismissedAt: '2026-10-08T19:41:36Z',
    instanceText: 'Read legacy data.',
    location: {
      path: 'src/legacy.rs',
      start_line: 10,
      end_line: 10,
      start_column: 3,
      end_column: 8,
    },
  });
  try {
    const write = () =>
      writeFileSync(join(dir, 'rust.sarif'), JSON.stringify(sarif(report)));
    write();
    assert.throws(() => checkCodeqlResults(dir), /Unresolved CodeQL finding/);
    assert.equal(checkCodeqlResults(dir, context), 1);
    for (const edit of [
      (a) => {
        a.state = 'open';
      },
      (a) => {
        a.dismissed_reason = "won't fix";
      },
      (a) => {
        a.dismissed_comment = '';
      },
      (a) => {
        a.dismissed_by = null;
      },
      (a) => {
        a.dismissed_at = null;
      },
      (a) => {
        a.tool.version = 'old';
      },
      (a) => {
        a.rule.id = 'other/rule';
      },
      (a) => {
        a.most_recent_instance.state = 'open';
      },
      (a) => {
        a.most_recent_instance.commit_sha = 'b'.repeat(40);
      },
      (a) => {
        a.most_recent_instance.ref = 'refs/heads/main';
      },
      (a) => {
        a.most_recent_instance.category = 'language:python';
      },
      (a) => {
        a.most_recent_instance.location.path = 'src/other.rs';
      },
      (a) => {
        a.most_recent_instance.location.start_line = 11;
      },
      (a) => {
        a.most_recent_instance.location.end_column = 9;
      },
      (a) => {
        a.most_recent_instance.message.text = 'Different data flow.';
      },
    ]) {
      const bad = JSON.parse(JSON.stringify(context));
      edit(bad.alerts[0]);
      assert.throws(
        () => checkCodeqlResults(dir, bad),
        /Unresolved CodeQL finding/
      );
    }
    for (const bad of [
      {},
      { ...context, alerts: {} },
      { ...context, sha: '' },
    ]) {
      assert.throws(() => checkCodeqlResults(dir, bad));
    }
    report.invocations[0].toolExecutionNotifications = [
      { message: { text: 'Partial extraction' } },
    ];
    write();
    assert.throws(
      () => checkCodeqlResults(dir, context),
      /Incomplete CodeQL analysis/
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a reviewed dismissal matches when CodeQL re-orders the data-flow paths', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codeql-reorder-'));
  // CodeQL numbers each data-flow path in the SARIF message.
  const finding = findingAt(
    'js/insufficient-password-hash',
    [
      'Password from [an access to primaryPassword](1) is hashed insecurely.',
      'Password from [a call to resolvePasswordKeys](2) is hashed insecurely.',
      'Password from [an access to passwordKeys](3) is hashed insecurely.',
    ].join('\n'),
    'src/nss.js',
    { startLine: 100, startColumn: 13, endColumn: 57 }
  );
  const report = run([finding]);
  report.tool.driver.semanticVersion = '2.27.6';
  // GitHub ingests the very same flows into the alert instance in another order.
  const context = dismissedContext({
    number: 24,
    ruleId: finding.ruleId,
    ref: 'refs/pull/219/merge',
    category: 'language:javascript-typescript',
    comment: 'NSS key4.db is fixed SHA-1; not a password store.',
    dismissedAt: '2026-09-29T07:00:08Z',
    instanceText: [
      'Password from a call to resolvePasswordKeys is hashed insecurely.',
      'Password from an access to primaryPassword is hashed insecurely.',
      'Password from an access to passwordKeys is hashed insecurely.',
    ].join('\n'),
    location: {
      path: 'src/nss.js',
      start_line: 100,
      end_line: 100,
      start_column: 13,
      end_column: 57,
    },
  });
  try {
    writeFileSync(join(dir, 'js.sarif'), JSON.stringify(sarif(report)));
    // Identical flow set in a different enumeration order: honoured.
    assert.equal(checkCodeqlResults(dir, context), 1);
    // A reworded flow is a different finding and must still fail the match.
    const reworded = JSON.parse(JSON.stringify(context));
    reworded.alerts[0].most_recent_instance.message.text = [
      'Password from a call to resolvePasswordKeys is hashed insecurely.',
      'Password from an access to primaryPassword is hashed insecurely.',
      'Password from an access to someOtherKey is hashed insecurely.',
    ].join('\n');
    assert.throws(
      () => checkCodeqlResults(dir, reworded),
      /Unresolved CodeQL finding/
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('SARIF gate rejects missing/invalid reports and checks every file/run/severity', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codeql-results-'));
  const check = (expected) => {
    const result = spawnSync(process.execPath, [fileURLToPath(cli), dir], {
      encoding: 'utf8',
      timeout: 5000,
    });
    assert.equal(result.status === 0, expected, result.stdout + result.stderr);
    return result;
  };
  const write = (value, name = 'rust.sarif') =>
    writeFileSync(
      join(dir, name),
      typeof value === 'string' ? value : JSON.stringify(value)
    );
  try {
    check(false);
    for (const invalid of [
      '{',
      {},
      sarif(),
      sarif({}),
      sarif({ ...run(), results: null }),
      sarif({ ...run(), invocations: [{ executionSuccessful: false }] }),
      sarif({ ...run(), invocations: [] }),
      sarif({ ...run(), results: [null] }),
    ]) {
      write(invalid);
      check(false);
    }
    write(sarif(run()));
    check(true);
    for (const level of ['error', 'warning', 'note', 'none', undefined]) {
      const finding = {
        ruleId: 'test/rule',
        message: { text: 'unresolved' },
        level,
      };
      write(sarif(run(), run([finding])));
      assert.match(check(false).stderr, /test\/rule/);
      write(sarif(run([{ ...finding, suppressions: [{ kind: 'inSource' }] }])));
      check(false);
      write(sarif(run([{ ...finding, baselineState: 'absent' }])));
      check(true);
    }
    write(sarif(run()));
    mkdirSync(join(dir, 'nested'));
    write(
      sarif(run([{ ruleId: 'test/second', message: { text: 'second file' } }])),
      'nested/actions.sarif'
    );
    check(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test(
  'SARIF invocation diagnostics gate extraction even with no findings',
  { timeout: 20000 },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'codeql-notifications-'));
    try {
      const check = (invocations) => {
        writeFileSync(
          join(dir, 'analysis.sarif'),
          JSON.stringify(sarif({ ...run(), invocations }))
        );
        return spawnSync(process.execPath, [fileURLToPath(cli), dir], {
          encoding: 'utf8',
          timeout: 5000,
        });
      };
      for (const field of [
        'toolExecutionNotifications',
        'toolConfigurationNotifications',
      ]) {
        const diagnostic = {
          descriptor: { id: 'extract/failure' },
          message: { text: 'Extraction failed' },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: 'src/lib.rs' },
                region: { startLine: 42 },
              },
            },
          ],
        };
        for (const level of ['error', 'warning', undefined]) {
          const result = check([
            { executionSuccessful: true },
            { executionSuccessful: true, [field]: [{ ...diagnostic, level }] },
          ]);
          assert.equal(result.status, 1);
          assert.match(result.stderr, /extract\/failure/);
          assert.match(result.stderr, /"src\/lib.rs":"42"/);
          assert.match(result.stderr, /Extraction failed/);
        }
        for (const value of [
          null,
          {},
          'invalid',
          [null],
          [1],
          [{}],
          [{ level: 'note' }],
          [{ message: { text: 'bad level' }, level: 'unknown' }],
          [{ message: 'invalid' }],
          [{ message: { text: 12 } }],
          [{ message: { text: 'null level' }, level: null }],
        ]) {
          const result = check([{ executionSuccessful: true, [field]: value }]);
          assert.equal(result.status, 1, JSON.stringify(value));
          assert.match(result.stderr, /Malformed SARIF notification/);
        }
        for (const level of ['note', 'none']) {
          const result = check([
            { executionSuccessful: true, [field]: [{ ...diagnostic, level }] },
          ]);
          assert.equal(result.status, 0, result.stderr);
        }
        assert.equal(
          check([{ executionSuccessful: true, [field]: [] }]).status,
          0
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
);

test('SARIF collects malformed items, diagnostics and findings across files without workflow commands', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codeql-all-problems-'));
  const payload = 'x\n::error title=spoof::fake\r::warning::fake';
  try {
    writeFileSync(join(dir, 'a.sarif'), '{');
    writeFileSync(
      join(dir, 'b.sarif'),
      JSON.stringify(
        sarif({
          ...run([
            null,
            {
              ruleId: payload,
              level: payload,
              message: { text: payload },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: payload },
                    region: { startLine: payload },
                  },
                },
              ],
            },
          ]),
          invocations: [
            {
              executionSuccessful: false,
              toolExecutionNotifications: [
                null,
                {
                  descriptor: { id: payload },
                  level: 'error',
                  message: { text: 'diagnostic' },
                },
              ],
              toolConfigurationNotifications: {},
            },
          ],
        })
      )
    );
    writeFileSync(
      join(dir, 'c.sarif'),
      JSON.stringify(
        sarif(
          run([
            {
              ruleId: 'malformed/location',
              message: { text: 'malformed object' },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: { toString: null } },
                    region: { startLine: { toString: null } },
                  },
                },
              ],
            },
            { ruleId: 'last/finding', message: { text: 'last file' } },
          ])
        )
      )
    );
    const result = spawnSync(process.execPath, [fileURLToPath(cli), dir], {
      encoding: 'utf8',
      timeout: 5000,
    });
    assert.equal(result.status, 1);
    for (const text of [
      'Invalid SARIF report',
      'Malformed SARIF notification:',
      'Malformed SARIF notification array',
      'Malformed SARIF result',
      'diagnostic',
      'last/finding',
      'Missing or unsuccessful',
      JSON.stringify(payload),
      JSON.stringify(JSON.stringify({ toString: null })),
    ]) {
      assert.ok(result.stderr.includes(text), text);
    }
    assert.doesNotMatch(result.stderr, /^::/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
