import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packedFilename } from '../../../../scripts/npm-pack-result.mjs';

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
