/** Guard the shared release dependency loader and its callers against CDN imports. */

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

const repositoryRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '..'
);

// Directories containing release automation.
const SCRIPT_DIRECTORIES = ['js/scripts', 'rust/scripts', 'scripts'];
const SHIM = 'use-module.mjs';

function scriptSources() {
  return SCRIPT_DIRECTORIES.flatMap((directory) =>
    readdirSync(join(repositoryRoot, directory))
      .filter((name) => name.endsWith('.mjs'))
      .map((name) => ({
        name: `${directory}/${name}`,
        source: readFileSync(join(repositoryRoot, directory, name), 'utf8'),
      }))
  );
}

describe('pipeline scripts use locked release dependencies', () => {
  it('finds the scripts it is meant to guard', () => {
    assert.ok(scriptSources().length > 10);
  });

  it('does not load release dependencies from a CDN', () => {
    const offenders = scriptSources()
      .filter(({ source }) =>
        /unpkg\.com\/use-m|await\s+use\(|eval\(\s*await\s*\(await\s*fetch\(/.test(
          source
        )
      )
      .map(({ name }) => name);
    assert.deepEqual(offenders, []);
  });

  it('routes every shim consumer through scripts/use-module.mjs', () => {
    const offenders = scriptSources()
      .filter(({ source }) =>
        /load(CommandStream|LinoArguments)\(/.test(source)
      )
      .filter(
        ({ name, source }) => !name.endsWith(SHIM) && !source.includes(SHIM)
      )
      .map(({ name }) => name);
    assert.deepEqual(offenders, []);
  });
});
