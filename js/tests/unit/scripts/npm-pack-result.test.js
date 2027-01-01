import { test } from 'node:test';
import assert from 'node:assert/strict';
import { permanentPublishFailure } from '../../../scripts/npm-registry.mjs';
import {
  checkedTarball,
  packedFilename,
} from '../../../../scripts/npm-pack-result.mjs';

test('packed consumer checks accept npm 11 arrays and npm 12 package maps', () => {
  const packageResult = { filename: 'browser-commander-0.35.1.tgz' };
  assert.equal(packedFilename([packageResult]), packageResult.filename);
  assert.equal(
    packedFilename({ 'browser-commander': packageResult }),
    packageResult.filename
  );
  for (const invalid of [
    null,
    'invalid',
    {},
    [],
    [packageResult, packageResult],
    [{}],
    [{ filename: '../outside.tgz' }],
    [{ filename: 'C:\\outside.tgz' }],
  ]) {
    assert.throws(() => packedFilename(invalid));
  }
});

test('packed consumers require size evidence within the upload budget', () => {
  const pkg = {
    filename: 'example.tgz',
    size: 157 * 1024 * 1024,
    files: [{ path: 'big.bin', size: 200000000 }],
  };
  assert.equal(checkedTarball([pkg]), pkg.filename);
  assert.throws(
    () => checkedTarball({ example: { ...pkg, size: pkg.size + 1 } }),
    /big.bin/
  );
  assert.throws(
    () => checkedTarball([{ filename: pkg.filename }]),
    /size evidence/
  );
});

test('publish retries distinguish permanent refusals from outages', () => {
  for (const message of [
    'npm error code E413',
    'npm error 403 Forbidden',
    'ENEEDAUTH',
    'E401',
    'E404',
  ]) {
    assert.ok(permanentPublishFailure(message));
  }
  for (const message of ['npm error 429', 'E503', 'ETIMEDOUT']) {
    assert.equal(permanentPublishFailure(message), false);
  }
});
