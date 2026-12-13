/**
 * textContent and innerText honor the index option (issue #221): with a
 * selector that matches two elements, `index: 1` reads the second match
 * instead of failing Playwright strict mode or silently returning the first.
 *
 *   RUN_E2E=true node scripts/run-tests.mjs \
 *     tests/e2e/issue-221-index-option.e2e.test.js
 */

import { it } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser } from '../../src/browser/launcher.js';
import { makeBrowserCommander } from '../../src/factory.js';
import { CHROME_LAUNCH_OPTIONS } from '../helpers/e2e-browser.js';

const HTML = '<div class="m">first</div><div class="m">second</div>';

for (const engine of ['playwright', 'puppeteer']) {
  it(
    `textContent and innerText read the indexed match with ${engine}`,
    { skip: process.env.RUN_E2E !== 'true', timeout: 60000 },
    async () => {
      const launched = await launchBrowser({
        engine,
        headless: true,
        ...CHROME_LAUNCH_OPTIONS,
      });
      const commander = makeBrowserCommander({ page: launched.page });
      try {
        await commander.setContent({ html: HTML });

        assert.equal(
          await commander.textContent({ selector: '.m', index: 0 }),
          'first'
        );
        assert.equal(
          await commander.textContent({ selector: '.m', index: 1 }),
          'second'
        );
        assert.equal(
          await commander.innerText({ selector: '.m', index: 1 }),
          'second'
        );
        // Without an index the selector still matches both elements, which
        // is the strict-mode failure the issue reported; the indexed reads
        // above are the fix.
        assert.equal(
          await commander.evaluate(
            (selector, index) =>
              document.querySelectorAll(selector)[index]?.textContent ?? null,
            '.m',
            1
          ),
          'second'
        );
      } finally {
        try {
          await commander.destroy();
        } finally {
          await launched.close();
        }
      }
    }
  );
}
