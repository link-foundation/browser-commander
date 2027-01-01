import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  copyFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { checkCookieFeatures } from '../../../../rust/scripts/check-cookie-features.mjs';
import { scanCompressed } from '../../../../scripts/check-secrets.mjs';
import { readCancelInProgress } from '../../../../scripts/read-job-cancel-in-progress.mjs';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const metadata = (features = []) => ({
  packages: [
    {
      name: 'cookie',
      version: '0.16.2',
      id: 'cookie-id',
      source: 'registry+https://github.com/rust-lang/crates.io-index',
    },
  ],
  resolve: { nodes: [{ id: 'cookie-id', features }] },
});

test('cookie advisory applicability requires exact locked package and safe resolved features', () => {
  assert.deepEqual(checkCookieFeatures(metadata()), []);
  assert.deepEqual(checkCookieFeatures(metadata(['percent-encode'])), [
    'percent-encode',
  ]);
  for (const features of [['private'], ['secure'], ['aes-gcm'], ['unknown']]) {
    assert.throws(() => checkCookieFeatures(metadata(features)));
  }
  for (const bad of [
    {},
    { ...metadata(), resolve: {} },
    { ...metadata(), packages: [] },
    {
      ...metadata(),
      packages: [metadata().packages[0], metadata().packages[0]],
    },
  ]) {
    assert.throws(() => checkCookieFeatures(bad));
  }
  const patched = metadata();
  patched.packages[0].source = 'git+https://example.com';
  assert.throws(() => checkCookieFeatures(patched));
});

test(
  'strict audit applies the feature proof to PR and main; all other findings fail',
  { skip: process.platform === 'win32' },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'audit-proof-'));
    const shell =
      process.env.ISSUE_198_AUDIT_SCRIPT ||
      join(root, 'rust/scripts/audit-lockfile.sh');
    try {
      mkdirSync(join(dir, 'scripts'));
      copyFileSync(
        join(root, 'rust/scripts/check-cookie-features.mjs'),
        join(dir, 'scripts/check-cookie-features.mjs')
      );
      writeFileSync(join(dir, 'metadata.json'), JSON.stringify(metadata()));
      writeFileSync(
        join(dir, 'cargo'),
        '#!/bin/sh\ncase "$1" in\nmetadata) cat metadata.json;;\naudit) case " $* " in *" --ignore "*) exit "${SECOND_STATUS:-0}";; *) cat report.json; exit "${AUDIT_STATUS:-1}";; esac;;\nesac\n',
        { mode: 0o755 }
      );
      const report = {
        vulnerabilities: {
          count: 1,
          list: [
            {
              advisory: { id: 'RUSTSEC-2026-0594' },
              package: { name: 'cookie', version: '0.16.2' },
            },
          ],
        },
        warnings: {},
      };
      const check = (expected, extra = {}) => {
        writeFileSync(join(dir, 'report.json'), JSON.stringify(report));
        const result = spawnSync('bash', [shell], {
          cwd: dir,
          env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, ...extra },
          encoding: 'utf8',
        });
        assert.equal(result.status, expected, result.stdout + result.stderr);
      };
      check(0, { GITHUB_EVENT_NAME: 'push' });
      check(0, { GITHUB_EVENT_NAME: 'pull_request' });
      check(2, { AUDIT_STATUS: '2' });
      check(1, { SECOND_STATUS: '1' });
      writeFileSync(
        join(dir, 'metadata.json'),
        JSON.stringify(metadata(['private']))
      );
      check(1);
      writeFileSync(join(dir, 'metadata.json'), JSON.stringify(metadata()));
      report.warnings = {
        unmaintained: [
          {
            advisory: { id: 'RUSTSEC-OTHER' },
            package: { name: 'other', version: '1.0.0' },
          },
        ],
      };
      check(1);
      report.warnings = {};
      report.vulnerabilities.list[0].advisory.id = 'RUSTSEC-OTHER';
      check(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
);

test(
  'dependency graph distinguishes disabled, permission denied and transient failure',
  { skip: process.platform === 'win32' },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'dependency-graph-'));
    try {
      writeFileSync(
        join(dir, 'gh'),
        [
          '#!/bin/sh',
          'if [ "$STATUS" = 0 ]; then echo "$ANSWER"; exit 0; fi',
          'echo "$ANSWER" >&2',
          'if [ "$ANSWER" = "rate limit (HTTP 403)" ]; then printf "%240000s" " " >&2; fi',
          'exit "$STATUS"',
        ].join('\n'),
        { mode: 0o755 }
      );
      const check = (answer, status, require, expected) => {
        const result = spawnSync(
          'bash',
          [
            join(root, 'scripts/check-dependency-graph.sh'),
            'base',
            'head',
            ...(require ? ['--require'] : []),
          ],
          {
            encoding: 'utf8',
            env: {
              ...process.env,
              PATH: `${dir}:${process.env.PATH}`,
              REPO: 'owner/repo',
              ANSWER: answer,
              STATUS: String(status),
              DEPENDENCY_GRAPH_DEBUG: '1',
              DEPENDENCY_GRAPH_ATTEMPTS: '2',
              DEPENDENCY_GRAPH_RETRY_SECONDS: '0',
            },
          }
        );
        assert.equal(result.status, expected, result.stdout + result.stderr);
        return result.stdout;
      };
      check('[]', 0, false, 0);
      for (const malformed of ['', '{}', '[null]', 'truncated', '[{}]']) {
        check(malformed, 0, false, 1);
      }
      assert.match(check('rate limit (HTTP 403)', 1, false, 1), /attempt 2\/2/);
      check('gh: dependency graph is disabled (HTTP 403)', 1, false, 0);
      check(
        'gh: dependency graph is disabled (HTTP 403)\nother error',
        1,
        false,
        1
      );
      check('gh: dependency graph is disabled (HTTP 403)', 1, true, 1);
      for (const answer of [
        'permission denied (HTTP 403)',
        'not found (HTTP 404)',
        'service unavailable (HTTP 503)',
        'rate limit (HTTP 429)',
        'connection reset',
      ]) {
        check(answer, 1, false, 1);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
);

test('compressed evidence is inspected and malformed or excessive payloads fail closed', () => {
  const found = [];
  scanCompressed('log.txt.gz', gzipSync('proof'), (name, bytes) =>
    found.push([name, bytes.toString()])
  );
  assert.deepEqual(found, [['log.txt', 'proof']]);
  assert.throws(() =>
    scanCompressed('log.gz', Buffer.from('not gzip'), () => {})
  );
  assert.throws(() =>
    scanCompressed('log.gz', gzipSync('bounded'), () => {}, { remaining: 2 })
  );
  assert.throws(() =>
    scanCompressed('log.tar.gz', gzipSync('not tar'), () => {})
  );
});

test('pipeline gate understands only the exact synchronize-only cancellation expression', () => {
  const source =
    "jobs:\n  check:\n    concurrency:\n      group: check\n      cancel-in-progress: ${{ github.event_name == 'pull_request' && github.event.action == 'synchronize' }}\n";
  const value = (context) =>
    readCancelInProgress(source, ['check'], context).get('check');
  assert.equal(
    value({ eventName: 'pull_request', action: 'synchronize' }),
    'true'
  );
  assert.equal(
    value({ eventName: 'pull_request', action: 'ready_for_review' }),
    'false'
  );
  assert.equal(value({ eventName: 'push', action: 'unused' }), 'false');
  assert.equal(value({}), 'unknown');
});
