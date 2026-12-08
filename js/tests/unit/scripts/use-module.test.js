import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

test('release packages resolve from the lockfile without a CDN', () => {
  const loader = new URL('../../../../scripts/use-module.mjs', import.meta.url);
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { loadCommandStream, loadLinoArguments } from ${JSON.stringify(loader.href)};
    const { $, shell } = loadCommandStream();
    if (typeof $ !== 'function' || typeof loadLinoArguments().makeConfig !== 'function' || !shell.settings().errexit) {
      process.exitCode = 1;
    }
  `,
    ],
    { encoding: 'utf8' }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});
