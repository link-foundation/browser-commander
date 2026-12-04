import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';
import { runInNewContext } from 'node:vm';
import { connectBrowserWithDependencies } from '../../../src/browser/connector.js';

const readme = readFileSync(
  new URL('../../../README.md', import.meta.url),
  'utf8'
);
const section = readme.split('#### Attach to hosted Chrome with Playwright')[1];
const snippet = section.match(/```javascript\r?\n([\s\S]*?)\r?\n```/)[1];
const body = snippet.replace(
  "import { connectBrowser } from 'browser-commander';",
  ''
);
const endpoint =
  'wss://chrome.example.test/devtools/browser/synthetic-id?token=synthetic-secret&route=a%2Fb';

async function runSnippet({ url = endpoint, failure, empty = false } = {}) {
  const calls = [];
  const output = [];
  const errors = [];
  const process = { env: { BROWSER_CDP_URL: url } };
  const page = {
    evaluate: async () => 'visible',
    title: async () => {
      calls.push('title');
      if (failure === 'title') {
        throw new Error(`Could not read ${endpoint}`);
      }
      return empty ? '' : 'Synthetic hosted page';
    },
  };
  const background = {
    evaluate: async () => 'hidden',
    title: async () => assert.fail('must select the visible tab'),
  };
  const browser = {
    contexts: () => [
      {
        pages: () => (empty ? [] : [background, page]),
        newPage: async () => {
          calls.push('newPage');
          return page;
        },
      },
    ],
    close: async () => {
      calls.push('close');
      if (failure === 'close') {
        throw new Error(`Could not disconnect ${endpoint}`);
      }
    },
  };
  await runInNewContext(`(async () => {\n${body}\n})()`, {
    process,
    console: {
      log: (message) => output.push(message),
      error: (message) => errors.push(message),
    },
    connectBrowser: (options) =>
      connectBrowserWithDependencies(options, {
        loadPlaywright: async () => ({
          chromium: {
            connectOverCDP: async (actualEndpoint, settings) => {
              calls.push('connect');
              assert.equal(actualEndpoint, endpoint);
              assert.deepEqual(settings, { timeout: 15_000 });
              if (failure === 'connect') {
                throw new Error(`Could not connect ${endpoint}`);
              }
              return browser;
            },
          },
        }),
      }),
  });
  return { calls, output, errors, exitCode: process.exitCode };
}

it(
  'runs the README with an unchanged authenticated WSS URL and disconnects after reading the selected tab',
  { timeout: 5_000 },
  async () => {
    const result = await runSnippet();
    assert.deepEqual(result, {
      calls: ['connect', 'title', 'close'],
      output: ['Synthetic hosted page'],
      errors: [],
      exitCode: undefined,
    });
  }
);

it(
  'allows a new hosted browser to create a blank tab with an empty title',
  { timeout: 5_000 },
  async () => {
    const result = await runSnippet({ empty: true });
    assert.deepEqual(result.calls, ['connect', 'newPage', 'title', 'close']);
    assert.deepEqual(result.output, ['']);
    assert.deepEqual(result.errors, []);
    assert.equal(result.exitCode, undefined);
  }
);

for (const failure of ['connect', 'title', 'close']) {
  it(
    `keeps the endpoint out of README error output after a ${failure} failure`,
    { timeout: 5_000 },
    async () => {
      const result = await runSnippet({ failure });
      assert.deepEqual(
        result.calls,
        failure === 'connect' ? ['connect'] : ['connect', 'title', 'close']
      );
      assert.deepEqual(result.errors, [
        'Could not attach to or read the hosted browser',
      ]);
      assert.equal(result.exitCode, 1);
      assert.doesNotMatch(
        [...result.output, ...result.errors].join('\n'),
        /chrome\.example\.test|synthetic-secret|synthetic-id/
      );
    }
  );
}

it(
  'requires the endpoint before attempting a connection',
  { timeout: 5_000 },
  async () => {
    await assert.rejects(
      runSnippet({ url: '' }),
      /Set BROWSER_CDP_URL to your hosted browser endpoint/
    );
  }
);
