import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('../../../../', import.meta.url));

for (const ecosystem of ['npm', 'cargo']) {
  test(
    `${ecosystem} audits every active nested lock and fails closed`,
    {
      skip: process.platform === 'win32',
      timeout: 15_000,
    },
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'nested-audit-'));
      const lock = ecosystem === 'npm' ? 'package-lock.json' : 'Cargo.lock';
      const manifest = ecosystem === 'npm' ? 'package.json' : 'Cargo.toml';
      const packageDir = ecosystem === 'npm' ? 'js' : 'rust';
      const nested = 'examples/fixture space\n';
      const calls = join(dir, 'calls.jsonl');
      const put = (name, value = '{}') => {
        const path = join(dir, name);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, value);
      };
      try {
        for (const project of [packageDir, nested]) {
          put(`${project}/${lock}`);
          put(`${project}/${manifest}`);
        }
        put(`dev/log/frozen/${lock}`);
        if (ecosystem === 'cargo') {
          put('experiments/issue-128/cargo-audit-warnings/Cargo.lock');
          put(
            'rust/scripts/audit-lockfile.sh',
            'echo core-proof\nexit "${CORE_STATUS:-0}"\n'
          );
        }
        const mock = join(dir, 'bin', ecosystem);
        put(
          `bin/${ecosystem}`,
          `#!/usr/bin/env node\nconst fs = require('node:fs');\nfs.appendFileSync(process.env.AUDIT_CALLS, JSON.stringify(process.argv.slice(2)) + '\\n');\nprocess.exit(Number(process.env.NESTED_STATUS || 0));\n`
        );
        execFileSync('chmod', ['+x', mock]);
        execFileSync('git', ['init', '--quiet', '--initial-branch=main'], {
          cwd: dir,
        });
        execFileSync('git', ['-c', 'core.autocrlf=false', 'add', '--', '.'], {
          cwd: dir,
        });
        const script =
          process.env[`ISSUE_198_${ecosystem.toUpperCase()}_LOCKS_SCRIPT`] ||
          join(root, `scripts/audit-${ecosystem}-locks.sh`);
        const run = (extra = {}) =>
          spawnSync('bash', [script], {
            cwd: join(dir, packageDir),
            encoding: 'utf8',
            env: {
              ...process.env,
              PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
              AUDIT_CALLS: calls,
              ...extra,
            },
          });
        const result = run();
        assert.equal(result.status, 0, result.stdout + result.stderr);
        const commands = readFileSync(calls, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line));
        assert.equal(commands.length, ecosystem === 'npm' ? 2 : 1);
        assert.ok(
          commands.some((args) => args.some((arg) => arg.includes(nested))),
          JSON.stringify(commands)
        );
        assert.ok(
          commands.every((args) =>
            args.includes(ecosystem === 'npm' ? '--audit-level=low' : '--deny')
          )
        );
        assert.doesNotMatch(result.stdout, /\n::warning::/);
        if (ecosystem === 'cargo') {
          assert.match(result.stdout, /core-proof/);
          assert.equal(run({ CORE_STATUS: '1' }).status, 1);
        }
        assert.equal(run({ NESTED_STATUS: '2' }).status, 1);
        rmSync(join(dir, nested, manifest));
        assert.equal(
          run().status,
          1,
          'a tracked lock with a missing manifest cannot pass'
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  );
}
