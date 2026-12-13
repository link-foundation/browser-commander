### Summary

`textContent` and `innerText` silently drop the `index` option, so they cannot read a specific match of a multi-match selector. On Playwright this fails with a strict-mode violation whenever the selector matches 2+ elements, even though the underlying `getLocatorOrElement` helper fully supports `index`.

### Version

browser-commander 0.37.0 (playwright engine, Chrome channel)

### Details

`getLocatorOrElement` (`src/elements/locators.js:37`) destructures `index` and honors it:

```js
export async function getLocatorOrElement(options = {}) {
  const { page, engine, selector, index } = options;
  // ...
  if (engine === 'playwright') {
    const locator = createPlaywrightLocator({ page, selector });
    return index === undefined ? locator : locator.nth(index);
  } else {
    return index === undefined
      ? await page.$(selector)
      : ((await page.$$(selector))[index] ?? null);
  }
}
```

But `textContent` (`src/elements/content.js:69`) never forwards it:

```js
export async function textContent(options = {}) {
  const { page, engine, selector, adapter: providedAdapter } = options;
  // ...
  const locatorOrElement = await getLocatorOrElement({
    page,
    engine,
    selector,
  });
```

`innerText` (`src/elements/content.js:37`) has the same shape. So `commander.textContent({ selector: '.m', index: 1 })` behaves exactly like `commander.textContent({ selector: '.m' })`.

### Reproduction

```js
import { launchRealBrowser, makeBrowserCommander } from 'browser-commander';

const { page, close } = await launchRealBrowser({
  channel: 'chrome',
  headless: true,
});
const commander = makeBrowserCommander({ page });
await commander.setContent({
  html: '<div class="m">first</div><div class="m">second</div>',
});

try {
  const text = await commander.textContent({ selector: '.m', index: 1 });
  console.log('UNEXPECTED SUCCESS:', JSON.stringify(text));
} catch (error) {
  console.log('BUG REPRODUCED:', error.message.split('\n')[0]);
}

await close();
```

Actual output:

```
BUG REPRODUCED: locator.textContent: Error: strict mode violation: locator('.m') resolved to 2 elements:
```

Expected: `'second'` (the match at `index: 1`), since `getLocatorOrElement` supports `index` and `textContent` routes through it.

### Impact

Reading the newest message on an accumulating chat page (a very common automation pattern) is impossible with `textContent`/`innerText`: the selector matches every message, strict mode rejects the multi-match locator, and `index` is ignored.

### Workaround

Read the match through `commander.evaluate` with a top-level function (engine-agnostic via the adapter):

```js
function readText(selector, index) {
  const nodes = document.querySelectorAll(selector);
  const node = nodes[index];
  return node ? node.textContent : '';
}

const text = await commander.evaluate({ fn: readText, args: [selector, index] });
```

This is what the any-ai-api web-access provider does (`src/providers/browser-commander-session.js`).

### Suggested fix

Destructure `index` in `textContent`/`innerText` and forward it to `getLocatorOrElement`, matching the option the helper already validates (`index must be a non-negative integer`).

