import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium } from '../../js/node_modules/playwright/index.mjs';
import {
  freePort,
  CHROME_LAUNCH_OPTIONS,
} from '../../js/tests/helpers/e2e-browser.js';

const execute = promisify(execFile);
const readme = await readFile(
  new URL('../../js/README.md', import.meta.url),
  'utf8'
);
const snippet = readme
  .split('#### Attach to hosted Chrome with Playwright')[1]
  .match(/```javascript\r?\n([\s\S]*?)\r?\n```/)[1]
  .replace(
    "'browser-commander'",
    JSON.stringify(new URL('../../js/src/index.js', import.meta.url).href)
  );
const profile = await mkdtemp(path.join(tmpdir(), 'commander-pr197-'));
const port = await freePort();
let owner;
let fresh;
try {
  owner = await chromium.launchPersistentContext(profile, {
    ...CHROME_LAUNCH_OPTIONS,
    headless: true,
    args: [...CHROME_LAUNCH_OPTIONS.args, `--remote-debugging-port=${port}`],
    timeout: 15_000,
  });
  const original = owner.pages()[0];
  await original.setContent('<title>Synthetic attachment fixture</title>');
  const version = await fetch(`http://127.0.0.1:${port}/json/version`).then(
    (response) => response.json()
  );
  const result = await execute(
    process.execPath,
    ['--input-type=module', '-e', snippet],
    {
      env: { ...process.env, BROWSER_CDP_URL: version.webSocketDebuggerUrl },
      maxBuffer: 64 * 1024,
    }
  );
  assert.equal(result.stdout.trim(), 'Synthetic attachment fixture');
  assert.equal(result.stderr, '');
  assert.equal(original.isClosed(), false);

  fresh = await chromium.connectOverCDP(version.webSocketDebuggerUrl, {
    timeout: 15_000,
  });
  assert.equal(fresh.contexts()[0].pages().length, 1);
  assert.equal(
    await fresh.contexts()[0].pages()[0].title(),
    'Synthetic attachment fixture'
  );
  await fresh.close();
  fresh = undefined;
  assert.equal(original.isClosed(), false);

  const unavailable = `ws://127.0.0.1:${await freePort()}/devtools/browser/missing?token=synthetic-secret`;
  await assert.rejects(
    execute(process.execPath, ['--input-type=module', '-e', snippet], {
      env: { ...process.env, BROWSER_CDP_URL: unavailable },
      maxBuffer: 64 * 1024,
    }),
    (error) => {
      assert.equal(error.code, 1);
      assert.equal(error.stdout, '');
      assert.equal(
        error.stderr.trim(),
        'Could not attach to or read the hosted browser'
      );
      assert.doesNotMatch(
        error.stdout + error.stderr,
        /synthetic-secret|devtools|127\.0\.0\.1/
      );
      return true;
    }
  );
  console.log(
    'PASS: README title, client exit, browser/tab survival, fresh attach, and private failure output'
  );
} finally {
  await fresh?.close();
  await owner?.close();
  await rm(profile, { recursive: true, force: true });
}
