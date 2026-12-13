import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  content,
  innerText,
  textContent,
  inputValue,
  getAttribute,
  getInputValue,
  logElementInfo,
} from '../../../src/elements/content.js';
import {
  createMockPlaywrightPage,
  createMockPuppeteerPage,
  createMockLogger,
} from '../../helpers/mocks.js';

describe('content', () => {
  describe('content', () => {
    for (const [engine, createPage] of [
      ['playwright', createMockPlaywrightPage],
      ['puppeteer', createMockPuppeteerPage],
    ]) {
      it(`should return the full page HTML for ${engine}`, async () => {
        const page = createPage();
        page.content = async () =>
          '<!doctype html><html><body>Hello</body></html>';

        const html = await content({ page, engine });

        assert.strictEqual(
          html,
          '<!doctype html><html><body>Hello</body></html>'
        );
      });
    }

    it('should return null on navigation errors', async () => {
      const page = createMockPlaywrightPage();
      page.content = async () => {
        throw new Error('Execution context was destroyed');
      };

      assert.strictEqual(await content({ page, engine: 'playwright' }), null);
    });
  });

  describe('innerText', () => {
    it('should return rendered text for Playwright', async () => {
      const page = createMockPlaywrightPage({
        elements: { main: { innerText: 'Rendered text', count: 1 } },
      });

      const text = await innerText({
        page,
        engine: 'playwright',
        selector: 'main',
      });

      assert.strictEqual(text, 'Rendered text');
    });

    it('should return rendered text for Puppeteer', async () => {
      const page = createMockPuppeteerPage({
        elements: { main: { innerText: 'Rendered text', count: 1 } },
      });
      page.evaluate = async () => 'Rendered text';

      const text = await innerText({
        page,
        engine: 'puppeteer',
        selector: 'main',
      });

      assert.strictEqual(text, 'Rendered text');
    });

    it('should default to the document body', async () => {
      const page = createMockPlaywrightPage({
        elements: { body: { innerText: 'Page text', count: 1 } },
      });

      assert.strictEqual(
        await innerText({ page, engine: 'playwright' }),
        'Page text'
      );
    });

    it('should return null when the element is not found', async () => {
      const page = createMockPuppeteerPage({
        elements: { main: { count: 0 } },
      });

      assert.strictEqual(
        await innerText({ page, engine: 'puppeteer', selector: 'main' }),
        null
      );
    });

    it('should return null on navigation errors', async () => {
      const page = createMockPlaywrightPage();
      page.locator = () => ({
        count: async () => 1,
        first() {
          return this;
        },
        innerText: async () => {
          throw new Error('Execution context was destroyed');
        },
      });

      assert.strictEqual(
        await innerText({ page, engine: 'playwright', selector: 'main' }),
        null
      );
    });
  });

  describe('textContent', () => {
    it('should throw when selector is not provided', async () => {
      const page = createMockPlaywrightPage();
      await assert.rejects(
        () => textContent({ page, engine: 'playwright' }),
        /selector is required/
      );
    });

    it('should return text content for Playwright', async () => {
      const page = createMockPlaywrightPage({
        elements: { div: { textContent: 'Hello World', count: 1 } },
      });
      const text = await textContent({
        page,
        engine: 'playwright',
        selector: 'div',
      });
      assert.strictEqual(text, 'Hello World');
    });

    it('should return text content for Puppeteer', async () => {
      const page = createMockPuppeteerPage({
        elements: { div: { textContent: 'Hello World', count: 1 } },
      });
      // Override evaluate to properly return textContent for this test
      page.evaluate = async (fn, el) =>
        // The fn is like: el => el.textContent
        // Return the configured text content
        'Hello World';
      const text = await textContent({
        page,
        engine: 'puppeteer',
        selector: 'div',
      });
      assert.strictEqual(text, 'Hello World');
    });

    it('should return null when element not found', async () => {
      const page = createMockPuppeteerPage({
        elements: { div: { count: 0 } },
      });
      const text = await textContent({
        page,
        engine: 'puppeteer',
        selector: 'div',
      });
      assert.strictEqual(text, null);
    });

    it('should handle navigation errors', async () => {
      const page = createMockPlaywrightPage();
      page.locator = () => ({
        textContent: async () => {
          throw new Error('Execution context was destroyed');
        },
      });
      const text = await textContent({
        page,
        engine: 'playwright',
        selector: 'div',
      });
      assert.strictEqual(text, null);
    });
  });

  describe('inputValue', () => {
    it('should throw when selector is not provided', async () => {
      const page = createMockPlaywrightPage();
      await assert.rejects(
        () => inputValue({ page, engine: 'playwright' }),
        /selector is required/
      );
    });

    it('should return input value for Playwright', async () => {
      const page = createMockPlaywrightPage({
        elements: { input: { value: 'test value', count: 1 } },
      });
      const value = await inputValue({
        page,
        engine: 'playwright',
        selector: 'input',
      });
      assert.strictEqual(value, 'test value');
    });

    it('should return input value for Puppeteer', async () => {
      const page = createMockPuppeteerPage({
        elements: { input: { value: 'test value', count: 1 } },
      });
      // Override evaluate to properly return value for this test
      page.evaluate = async (fn, el) =>
        // The fn is like: el => el.value
        // Return the configured value
        'test value';
      const value = await inputValue({
        page,
        engine: 'puppeteer',
        selector: 'input',
      });
      assert.strictEqual(value, 'test value');
    });

    it('should return empty string when element not found', async () => {
      const page = createMockPuppeteerPage({
        elements: { input: { count: 0 } },
      });
      const value = await inputValue({
        page,
        engine: 'puppeteer',
        selector: 'input',
      });
      assert.strictEqual(value, '');
    });

    it('should handle navigation errors', async () => {
      const page = createMockPlaywrightPage();
      page.locator = () => ({
        inputValue: async () => {
          throw new Error('Execution context was destroyed');
        },
      });
      const value = await inputValue({
        page,
        engine: 'playwright',
        selector: 'input',
      });
      assert.strictEqual(value, '');
    });
  });

  describe('getAttribute', () => {
    it('should throw when selector is not provided', async () => {
      const page = createMockPlaywrightPage();
      await assert.rejects(
        () => getAttribute({ page, engine: 'playwright', attribute: 'href' }),
        /selector and attribute are required/
      );
    });

    it('should throw when attribute is not provided', async () => {
      const page = createMockPlaywrightPage();
      await assert.rejects(
        () => getAttribute({ page, engine: 'playwright', selector: 'a' }),
        /selector and attribute are required/
      );
    });

    it('should return attribute value for Playwright', async () => {
      const page = createMockPlaywrightPage({
        elements: { a: { href: 'https://example.com', count: 1 } },
      });
      const value = await getAttribute({
        page,
        engine: 'playwright',
        selector: 'a',
        attribute: 'href',
      });
      assert.strictEqual(value, 'https://example.com');
    });

    it('should return null when attribute not found', async () => {
      const page = createMockPlaywrightPage({
        elements: { a: { count: 1 } },
      });
      const value = await getAttribute({
        page,
        engine: 'playwright',
        selector: 'a',
        attribute: 'nonexistent',
      });
      assert.strictEqual(value, null);
    });

    it('should return null when element not found', async () => {
      const page = createMockPuppeteerPage({
        elements: { a: { count: 0 } },
      });
      const value = await getAttribute({
        page,
        engine: 'puppeteer',
        selector: 'a',
        attribute: 'href',
      });
      assert.strictEqual(value, null);
    });

    it('should handle navigation errors', async () => {
      const page = createMockPlaywrightPage();
      page.locator = () => ({
        getAttribute: async () => {
          throw new Error('Execution context was destroyed');
        },
      });
      const value = await getAttribute({
        page,
        engine: 'playwright',
        selector: 'a',
        attribute: 'href',
      });
      assert.strictEqual(value, null);
    });
  });

  describe('getInputValue', () => {
    it('should throw when locatorOrElement is not provided', async () => {
      const page = createMockPlaywrightPage();
      await assert.rejects(
        () => getInputValue({ page, engine: 'playwright' }),
        /locatorOrElement is required/
      );
    });

    it('should return value from locator', async () => {
      const page = createMockPlaywrightPage();
      const mockLocator = {
        inputValue: async () => 'locator value',
      };
      const adapter = {
        getInputValue: async () => 'adapter value',
      };
      const value = await getInputValue({
        page,
        engine: 'playwright',
        locatorOrElement: mockLocator,
        adapter,
      });
      assert.strictEqual(value, 'adapter value');
    });

    it('should handle navigation errors', async () => {
      const page = createMockPlaywrightPage();
      const mockLocator = {};
      const adapter = {
        getInputValue: async () => {
          throw new Error('Execution context was destroyed');
        },
      };
      const value = await getInputValue({
        page,
        engine: 'playwright',
        locatorOrElement: mockLocator,
        adapter,
      });
      assert.strictEqual(value, '');
    });
  });

  describe('logElementInfo', () => {
    it('should not throw when locatorOrElement is not provided', async () => {
      const page = createMockPlaywrightPage();
      const log = createMockLogger();
      await logElementInfo({ page, engine: 'playwright', log });
      // Should not throw
    });

    it('should log element information', async () => {
      const page = createMockPlaywrightPage({
        elements: { button: { textContent: 'Click me', count: 1 } },
      });
      const log = createMockLogger({ collectLogs: true });
      const mockLocator = {
        evaluate: async (fn) => 'BUTTON',
        textContent: async () => 'Click me',
      };
      const adapter = {
        evaluateOnElement: async () => 'BUTTON',
        getTextContent: async () => 'Click me',
      };

      await logElementInfo({
        page,
        engine: 'playwright',
        log,
        locatorOrElement: mockLocator,
        adapter,
      });
      // Should log without error
    });

    it('should handle navigation errors', async () => {
      const page = createMockPlaywrightPage();
      const log = createMockLogger();
      const mockLocator = {};
      const adapter = {
        evaluateOnElement: async () => {
          throw new Error('Execution context was destroyed');
        },
      };

      await logElementInfo({
        page,
        engine: 'playwright',
        log,
        locatorOrElement: mockLocator,
        adapter,
      });
      // Should not throw
    });
  });
});

// Issue #221: textContent and innerText dropped the index option, so a
// multi-match selector hit Playwright strict mode and Puppeteer silently
// returned the first match. getLocatorOrElement already supports index; these
// tests pin that every content reader forwards it.
function mockPlaywrightNth(page) {
  const nthIndexes = [];
  page.locator = () => ({
    nth(i) {
      nthIndexes.push(i);
      return {
        textContent: async () => `text-${i}`,
        innerText: async () => `text-${i}`,
        inputValue: async () => `value-${i}`,
        getAttribute: async (name) => `${name}-${i}`,
      };
    },
    textContent: async () => 'text-all',
    innerText: async () => 'text-all',
    inputValue: async () => 'value-all',
    getAttribute: async (name) => `${name}-all`,
  });
  return nthIndexes;
}

function mockPuppeteerIndexedElements(page) {
  page.$$ = async () => [
    {
      textContent: 'first',
      innerText: 'first',
      value: 'first-value',
      getAttribute: (name) => (name === 'data-target' ? 'first-attr' : null),
    },
    {
      textContent: 'second',
      innerText: 'second',
      value: 'second-value',
      getAttribute: (name) => (name === 'data-target' ? 'second-attr' : null),
    },
  ];
  page.evaluate = async (fn, ...args) => fn(...args);
}

describe('content index option (issue #221)', () => {
  // Each reader is checked on both engines: Playwright through the index
  // locator.nth receives, Puppeteer through the element array
  // getLocatorOrElement indexes into.
  const readers = [
    {
      name: 'textContent',
      read: textContent,
      selector: '.m',
      options: {},
      indexed: 'text-1',
      second: 'second',
    },
    {
      name: 'innerText',
      read: innerText,
      selector: '.m',
      options: {},
      indexed: 'text-1',
      second: 'second',
    },
    {
      name: 'inputValue',
      read: inputValue,
      selector: 'input',
      options: {},
      indexed: 'value-1',
      second: 'second-value',
    },
    {
      name: 'getAttribute',
      read: getAttribute,
      selector: 'a',
      options: { attribute: 'data-target' },
      indexed: 'data-target-1',
      second: 'second-attr',
    },
  ];

  for (const { name, read, selector, options, indexed, second } of readers) {
    it(`${name} forwards index 1 to Playwright's nth`, async () => {
      const page = createMockPlaywrightPage();
      const nthIndexes = mockPlaywrightNth(page);

      const value = await read({
        page,
        engine: 'playwright',
        selector,
        ...options,
        index: 1,
      });

      assert.deepStrictEqual(nthIndexes, [1]);
      assert.strictEqual(value, indexed);
    });

    it(`${name} reads the indexed match with Puppeteer`, async () => {
      const page = createMockPuppeteerPage();
      mockPuppeteerIndexedElements(page);

      const value = await read({
        page,
        engine: 'puppeteer',
        selector,
        ...options,
        index: 1,
      });

      assert.strictEqual(value, second);
    });
  }

  it('index 0 selects the first match on both engines', async () => {
    const page = createMockPlaywrightPage();
    const nthIndexes = mockPlaywrightNth(page);

    assert.strictEqual(
      await textContent({
        page,
        engine: 'playwright',
        selector: '.m',
        index: 0,
      }),
      'text-0'
    );
    assert.deepStrictEqual(nthIndexes, [0]);

    const puppeteerPage = createMockPuppeteerPage();
    mockPuppeteerIndexedElements(puppeteerPage);
    assert.strictEqual(
      await textContent({
        page: puppeteerPage,
        engine: 'puppeteer',
        selector: '.m',
        index: 0,
      }),
      'first'
    );
  });

  it('rejects an index that is not a non-negative integer', async () => {
    const page = createMockPlaywrightPage();

    await assert.rejects(
      () =>
        textContent({
          page,
          engine: 'playwright',
          selector: '.m',
          index: -1,
        }),
      /index must be a non-negative integer/
    );
    await assert.rejects(
      () =>
        getAttribute({
          page,
          engine: 'playwright',
          selector: 'a',
          attribute: 'href',
          index: 1.5,
        }),
      /index must be a non-negative integer/
    );
  });

  it('omitting index keeps the unindexed first-match behavior', async () => {
    const page = createMockPlaywrightPage();
    const nthIndexes = mockPlaywrightNth(page);

    // Without an index the locator stays un-nth'd: the pre-fix path.
    assert.strictEqual(
      await innerText({ page, engine: 'playwright', selector: '.m' }),
      'text-all'
    );
    assert.deepStrictEqual(nthIndexes, []);
  });
});
