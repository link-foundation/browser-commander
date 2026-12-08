import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { launchBrowser } from '../../js/src/browser/launcher.js';
import { startSessionCookieHost } from '../../js/tests/helpers/fixture-server.js';

const userDataDir = await mkdtemp(join(tmpdir(), 'commander-216-profile-'));
const server = await startSessionCookieHost();
const options = { headless: true, userDataDir };
try {
  const first = await launchBrowser(options);
  try {
    console.log('Executable', first.executablePath, 'args', first.args);
    await first.page.goto(`${server.baseUrl}/login`);
    await first.page.evaluate(() => window.open('/other', '_blank') !== null);
    console.log(
      'Tabs before exit',
      first.page
        .context()
        .pages()
        .map((page) => page.url())
    );
  } finally {
    await first.close();
  }
  console.log(
    'Default profile files',
    await readdir(join(userDataDir, 'Default'))
  );

  const second = await launchBrowser(options);
  try {
    console.log(
      'Tabs after restart',
      second.page
        .context()
        .pages()
        .map((page) => page.url())
    );
    await second.page.goto(`${server.baseUrl}/check`);
    console.log(
      'Cookie after restart',
      await second.page.evaluate(() => document.cookie)
    );
  } finally {
    await second.close();
  }
} finally {
  await server.close();
  await rm(userDataDir, { recursive: true, force: true });
}
