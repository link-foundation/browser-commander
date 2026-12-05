import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { packedFilename } from '../../../../scripts/npm-pack-result.mjs';

const root = fileURLToPath(new URL('../../../../', import.meta.url));

test(
  'consumer rebuild allows the PTY and blocks unused SQLite without warnings',
  { skip: process.platform === 'win32', timeout: 30_000 },
  () => {
    const directory = mkdtempSync(join(tmpdir(), 'consumer-script-policy-'));
    const npm = (cwd, ...args) => {
      const result = spawnSync('npm', args, { cwd, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      return result.stdout + result.stderr;
    };
    try {
      const versions = { 'node-pty': '1.1.0', 'better-sqlite3': '13.0.3' };
      const tarballs = [];
      for (const [name, version] of Object.entries(versions)) {
        const fixture = join(directory, name);
        mkdirSync(fixture);
        writeFileSync(
          join(fixture, 'package.json'),
          JSON.stringify({
            name,
            version,
            scripts: {
              install:
                "node -e \"require('node:fs').writeFileSync('built', 'yes')\"",
            },
          })
        );
        const packed = npm(
          fixture,
          'pack',
          '--ignore-scripts',
          '--json',
          '--pack-destination',
          directory
        );
        tarballs.push(join(directory, packedFilename(JSON.parse(packed))));
      }
      const consumer = join(directory, 'consumer');
      mkdirSync(consumer);
      const source = readFileSync(
        process.env.ISSUE_198_CONSUMER_SCRIPT ||
          join(root, 'experiments/issue-168/check-consumer.sh'),
        'utf8'
      );
      const manifestPath = join(consumer, 'package.json');
      writeFileSync(
        manifestPath,
        /printf '%s\\n' '([^']+)' > package.json/.exec(source)[1]
      );
      npm(
        consumer,
        'install',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        ...tarballs
      );
      // Tiny packages stand in for the exact registry identities. npm 12
      // checks trusted lock URLs AND dependency edges, rather than names in
      // arbitrary tarballs. No download or native compilation is needed.
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      manifest.dependencies = versions;
      writeFileSync(manifestPath, JSON.stringify(manifest));
      for (const filename of [
        'package-lock.json',
        'node_modules/.package-lock.json',
      ]) {
        const path = join(consumer, filename);
        const lock = JSON.parse(readFileSync(path, 'utf8'));
        if (lock.packages['']) {
          lock.packages[''].dependencies = versions;
        }
        for (const [name, version] of Object.entries(versions)) {
          lock.packages[`node_modules/${name}`].resolved =
            `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`;
        }
        writeFileSync(path, JSON.stringify(lock));
      }
      const rebuilt = npm(consumer, 'rebuild', '--offline');
      assert.doesNotMatch(rebuilt, /npm warn/);
      assert.equal(
        readFileSync(join(consumer, 'node_modules/node-pty/built'), 'utf8'),
        'yes'
      );
      assert.equal(
        existsSync(join(consumer, 'node_modules/better-sqlite3/built')),
        false
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
);
