/** Release commands must reject on nonzero exits and preserve interpolated arguments. */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { shell } from 'command-stream';
import { fileURLToPath } from 'node:url';

import { loadCommandStream } from '../../../../scripts/use-module.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

function itWithShell(name, body) {
  it(name, async (t) => {
    const { errexit, verbose, xtrace } = shell.settings();
    t.after(() => {
      shell.errexit(errexit);
      shell.verbose(verbose);
      shell.xtrace(xtrace);
    });
    await body(loadCommandStream().$);
  });
}

describe('loadCommandStream makes a failed command fail', () => {
  itWithShell(
    'rejects on a non-zero exit and reports the exit code',
    async ($) => {
      await assert.rejects(
        () => $`${process.execPath} -e "process.exit(7)"`,
        (error) => {
          assert.equal(
            error.exitCode,
            7,
            'the exit code must survive on the error'
          );
          return true;
        },
        'a command exiting 7 must reject, not resolve'
      );
    }
  );

  itWithShell('still resolves with stdout on success', async ($) => {
    // errexit must not turn every command into a throw: the success path is
    // what the release scripts read version numbers and git status out of.
    const result = await $`echo errexit-ok`;
    assert.match(String(result.stdout), /errexit-ok/);
  });

  itWithShell(
    'reports a non-zero exit for the exact command that broke the Rust release',
    async ($) => {
      // `git diff --cached --quiet` exits 1 when there ARE staged changes.
      // rust/scripts/version-and-commit.mjs relied on that becoming a rejection
      // and, because it did not, reported "No changes to commit" after staging
      // two modified files. `false` stands in for it here so the test needs no
      // git fixture; the contract under test is identical.
      await assert.rejects(
        () => $`${process.execPath} -e "process.exit(1)"`,
        'a command exiting 1 must reject'
      );
    }
  );
});

describe('command-stream quotes interpolated values itself', () => {
  // Release workflows use POSIX shell commands.
  // `${value}` in a `$` template is passed through as one argument, quoted by
  // the library. Escaping by hand on top of that is not a no-op: inside
  // `"${…}"` the backslashes survive into the argument. CodeQL flagged the
  // hand escaping in js/scripts/version-and-commit.mjs
  // (js/incomplete-sanitization, issue #128); this pins why it was removed.
  const message = 'a "quoted" $HOME `id` back\\slash';

  itWithShell('passes a bare interpolation through unchanged', async ($) => {
    const result = await $({ mirror: false })`printf '%s' ${message}`;
    assert.equal(String(result.stdout), message);
  });

  itWithShell('keeps hand-added backslashes inside quotes', async ($) => {
    // What the removed code produced: `"` escaped, nothing else.
    const handEscaped = 'a \\"quoted\\" $HOME `id` back\\slash';
    const result = await $({ mirror: false })`printf '%s' "${handEscaped}"`;
    assert.notEqual(String(result.stdout), message);
  });

  it('no release script escapes quotes by hand before interpolating', () => {
    const offenders = ['js/scripts', 'rust/scripts']
      .flatMap((dir) =>
        readdirSync(join(REPO_ROOT, dir))
          .filter((name) => name.endsWith('.mjs'))
          .map((name) => join(dir, name))
      )
      .filter((file) =>
        /\.replace\(\/"\/g/.test(readFileSync(join(REPO_ROOT, file), 'utf8'))
      );
    assert.deepEqual(offenders, []);
  });
});
