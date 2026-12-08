import { createRequire } from 'node:module';
import { debug, isDebugEnabled } from './debug-print.mjs';

// Release scripts in every language use the same lockfile.
const require = createRequire(new URL('../js/package.json', import.meta.url));

/**
 * All the text a `command-stream` rejection carries, as one string.
 *
 * With `errexit` on, a failed command rejects with
 *
 *   message : "Command failed with exit code 101"
 *   code    : 101
 *   stdout  : ""
 *   stderr  : "error: crate version 0.10.11 is already uploaded"
 *
 * The reason a caller needs to branch on — "already exists", "already
 * uploaded" — is in `stderr` or `stdout`, never in `message`. Call sites that
 * test `error.message.includes(...)` therefore stop matching as soon as the
 * promise genuinely rejects, which would turn a harmless re-run over an
 * already-published version into a failed release. Use this instead.
 *
 * @param {unknown} error value caught from an awaited `$` call
 * @returns {string} message, stdout and stderr joined; empty for nullish input
 */
export function commandErrorText(error) {
  if (error === null || error === undefined) {
    return '';
  }
  if (typeof error === 'string') {
    return error;
  }
  const parts = [error.message, error.stdout, error.stderr]
    .map((part) => (part === null || part === undefined ? '' : String(part)))
    .filter(Boolean);
  return parts.join('\n');
}

export function loadCommandStream() {
  const commandStream = require('command-stream');
  // Release scripts catch non-zero exits to handle reruns and report failures.
  const { shell } = commandStream;
  shell.errexit(true);
  if (isDebugEnabled()) {
    shell.verbose(true);
    shell.xtrace(true);
  }
  debug('configured command-stream shell', { settings: shell.settings() });
  return commandStream;
}

export function loadLinoArguments() {
  return require('lino-arguments');
}
