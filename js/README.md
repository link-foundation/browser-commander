# Browser Commander

A universal browser automation library for JavaScript/TypeScript that supports Playwright, Puppeteer, and Selenium with a unified API. The key focus is on **stoppable page triggers** - ensuring automation logic is properly mounted/unmounted during page navigation.

See [engine support and native/CLI defaults](https://github.com/link-foundation/browser-commander/blob/main/docs/engine-support.md) for the
cross-language API matrix and Selenium examples.

## Installation

```bash
npm install browser-commander
```

Standalone installs include the lightweight ProcessRunner from command-stream.
If your application already uses command-stream (`^3.1.0 || ^4.0.2`), Browser
Commander uses that peer. When packaging from source, run `npm ci --ignore-scripts`
and then `npm pack` so the prepack step builds the standalone runner.

You'll also need Playwright, Puppeteer or Selenium WebDriver:

```bash
# With Playwright
npm install playwright

# Or with Puppeteer
npm install puppeteer

# Or with Selenium WebDriver (W3C WebDriver + WebDriver BiDi)
npm install selenium-webdriver
```

## Documentation

Generate the JavaScript API reference locally with:

```bash
npm run docs:api
```

The repository Documentation workflow also combines this JSDoc output with Rust `cargo doc` output for GitHub Pages publishing from `main`.

## Core Concept: Page State Machine

Browser Commander manages the browser as a state machine with two states:

```
+------------------+                      +------------------+
|                  |   navigation start   |                  |
|  WORKING STATE   | -------------------> |  LOADING STATE   |
|  (action runs)   |                      |  (wait only)     |
|                  |   <-----------------  |                  |
+------------------+     page ready       +------------------+
```

**LOADING STATE**: Page is loading. Only waiting/tracking operations are allowed. No automation logic runs.

**WORKING STATE**: Page is fully loaded (30 seconds of network idle). Page triggers can safely interact with DOM.

## Quick Start

```javascript
import {
  launchBrowser,
  makeBrowserCommander,
  makeUrlCondition,
} from 'browser-commander';

// 1. Launch browser
const { browser, page } = await launchBrowser({ engine: 'playwright' });

// 2. Create commander
const commander = makeBrowserCommander({ page, verbose: true });

// 3. Register page trigger with condition and action
commander.pageTrigger({
  name: 'example-trigger',
  condition: makeUrlCondition('*example.com*'), // matches URLs containing 'example.com'
  action: async (ctx) => {
    // ctx.commander has all methods, but they throw ActionStoppedError if navigation happens
    // ctx.checkStopped() - call in loops to check if should stop
    // ctx.abortSignal - use with fetch() for cancellation
    // ctx.onCleanup(fn) - register cleanup when action stops

    console.log(`Processing: ${ctx.url}`);

    // Safe iteration - stops if navigation detected
    await ctx.forEach(['item1', 'item2'], async (item) => {
      await ctx.commander.clickButton({ selector: `[data-id="${item}"]` });
    });
  },
});

// 4. Navigate - action auto-starts when page is ready
await commander.goto({ url: 'https://example.com' });

// Or safely replace the document with in-memory HTML
await commander.setContent({
  html: '<h1>Hi</h1>',
  waitUntil: 'networkidle',
});

// 5. Cleanup
await commander.destroy();
await browser.close();
```

`launchBrowser()` starts Chrome for Testing by default and then attaches to it.
It uses a fresh temporary profile and a reserved debugging port. Chrome for
Testing also gets its [default restriction preset](https://github.com/link-foundation/browser-commander/blob/main/docs/chrome-for-testing.md).
Select an installed browser with `channel` or `executablePath`; its real launch
uses `--user-data-dir=<fresh temporary profile> --remote-debugging-port=<reserved port> about:blank`
without engine automation switches. The temporary profile is deleted by
`browser.close()`.

```javascript
const { browser, page } = await launchBrowser({
  engine: 'playwright',
  channel: 'msedge', // or executablePath: '/usr/bin/google-chrome'
  userDataDir: '/tmp/my-profile', // keep the profile instead of a temporary one
  extraArgs: ['--lang=en-US'],
  // Opt-in restrictions, by name (see the table linked below).
  restrictions: ['no-sync', 'no-translate'],
});
```

Every switch Browser Commander used to add on its own is available as a named
[launch restriction](https://github.com/link-foundation/browser-commander/blob/main/docs/feature-parity.md#launch-command-line-and-opt-in-restrictions);
`restrictions: ['legacy-defaults']` restores the old `CHROME_ARGS`. Pass
`launch: 'engine'` to use Playwright's `launchPersistentContext()` or
`puppeteer.launch()` instead; the engine then adds its own switches, and
`ignoreDefaultArgs` removes them.

Attach to a Chrome-family browser that is already listening for CDP connections:

```javascript
import { connectBrowser, makeBrowserCommander } from 'browser-commander';

const { browser, page } = await connectBrowser({
  engine: 'playwright', // or 'puppeteer'
  cdpEndpoint: 'http://127.0.0.1:9222',
});
const commander = makeBrowserCommander({ page });
```

Attachment cannot change the existing process's launch arguments. For a local
browser, use a fixed `--remote-debugging-port` and a dedicated
`--user-data-dir`, or let `launchBrowser()`/`launchRealBrowser()` start it.
For a provider-managed browser, see
[Attach to hosted Chrome with Playwright](https://github.com/link-foundation/browser-commander/blob/main/js/README.md#attach-to-hosted-chrome-with-playwright).

`launchRealBrowser()` is the lower-level helper behind the default launch: it
starts Chrome for Testing, or an explicitly selected installed Chrome, Edge,
Brave, or Chromium, on a reserved loopback port, confirms from the browser's own
`DevTools listening on` line
that the port is really its own (retrying on a port race), and attaches. It
always uses a dedicated profile; Chrome 136 and newer do not honor remote
debugging switches for the default profile. See the
[Chrome remote-debugging security change](https://developer.chrome.com/blog/remote-debugging-port).

```javascript
import { launchRealBrowser } from 'browser-commander';

const connection = await launchRealBrowser({
  engine: 'puppeteer',
  channel: 'chrome',
  userDataDir: '/tmp/my-automation-profile',
  extraArgs: ['--lang=en-US'],
  restrictions: ['no-default-browser-check'],
  seedCookies: [
    { name: 'session', value: 'saved', url: 'https://example.com' },
  ],
});
await connection.browser.close();
```

Cookie seeding copies only cookies you explicitly provide. To seed a dedicated
profile from one of your installed browser profiles, use the explicit local
cookie-import helper:

```javascript
import {
  launchAndConnectRealBrowser,
  listBrowserProfiles,
  readBrowserCookies,
} from 'browser-commander';

console.log(await listBrowserProfiles({ browser: 'chrome' }));

const cookies = await readBrowserCookies({
  browser: 'chrome', // chrome, edge, brave, chromium, or firefox
  profile: 'Default',
  domainFilter: 'example.com',
  cache: { ttlMinutes: 60 },
});

const connection = await launchAndConnectRealBrowser({
  engine: 'playwright',
  channel: 'chrome',
  userDataDir: '/tmp/my-dedicated-profile',
  seedCookies: cookies,
});
```

The import stays on the local machine and runs only when called. It never sends
cookie data anywhere. Decrypted result and derived-key cache files are stored
under `~/.browser-commander/cookie-cache/` with owner-only permissions. The
default 60-minute TTL and a cross-process lock ensure that concurrent or repeated
scripts touch Keychain, libsecret/KWallet, or DPAPI at most once per TTL window.
Set `refresh: true` to force a new read, customize `cache.dir`/`ttlMinutes`, or
set `cache: false` to opt out of disk caching.
`launchAndConnectRealBrowser()` remains available as a descriptive alias.
The remote-debugging and profile switches are always managed;
`headless: true` adds `--headless=new`.

Reuse a saved authenticated session by passing Playwright-compatible storage
state as a JSON file path or object. Cookies and localStorage are restored for
both engines:

```javascript
import { launchBrowser, saveStorageState } from 'browser-commander';

const { browser, page } = await launchBrowser({
  engine: 'playwright',
  storageState: './gmail-state.json',
});

// Save the current session for a later launch.
await saveStorageState(page, './gmail-state.json');
```

## Browser Commander Tests

`browser-commander/tests` adds browser fixtures and scheduling helpers on top of
[`test-anywhere`](https://github.com/link-foundation/test-anywhere). It keeps
tests portable across Node.js, Bun, and Deno while running the same browser
scenario against Playwright, Puppeteer, and Selenium.

```javascript
import { assert, browserTest } from 'browser-commander/tests';

browserTest(
  'loads example.com',
  async ({ commander, engine }) => {
    await commander.goto({
      url: 'https://example.com',
      waitForNetworkIdle: false,
    });

    const heading = await commander.textContent({ selector: 'h1' });
    assert.ok(heading.includes('Example Domain'), `${engine} should work`);
  },
  {
    engines: ['playwright', 'puppeteer'],
    launchOptions: { headless: true },
    retries: 1,
    timeoutMs: 60000,
  }
);
```

The test helpers provide:

- `browserTest()` and `defineBrowserTests()` for Playwright/Puppeteer matrices.
- Automatic fixture cleanup with `commander.destroy()` and `browser.close()`.
- `retries`, per-test `timeoutMs`, and failure artifacts under
  `test-results/browser-commander` by default.
- Historical duration tracking in `tests/.browser-commander-test-timings.json`
  when a `tests` directory exists.
- Longest-first ordering and balanced shard planning. Set
  `BROWSER_COMMANDER_TEST_SHARD=1/3` to select a shard.
- Re-exported `test-anywhere` APIs such as `test`, `describe`, `it`, `assert`,
  `expect`, and lifecycle hooks.

See
[`examples/browser-commander-tests.example.js`](examples/browser-commander-tests.example.js)
for a runnable example.

## URL Condition Helpers

The `makeUrlCondition` helper makes it easy to create URL matching conditions:

```javascript
import {
  makeUrlCondition,
  allConditions,
  anyCondition,
  notCondition,
} from 'browser-commander';

// Exact URL match
makeUrlCondition('https://example.com/page');

// Contains substring (use * wildcards)
makeUrlCondition('*checkout*'); // URL contains 'checkout'
makeUrlCondition('*example.com*'); // URL contains 'example.com'

// Starts with / ends with
makeUrlCondition('/api/*'); // starts with '/api/'
makeUrlCondition('*.json'); // ends with '.json'

// Express-style route patterns
makeUrlCondition('/vacancy/:id'); // matches /vacancy/123
makeUrlCondition('https://hh.ru/vacancy/:vacancyId'); // matches specific domain + path
makeUrlCondition('/user/:userId/profile'); // multiple segments

// RegExp
makeUrlCondition(/\/product\/\d+/);

// Custom function (receives full context)
makeUrlCondition((url, ctx) => {
  const parsed = new URL(url);
  return (
    parsed.pathname.startsWith('/admin') && parsed.searchParams.has('edit')
  );
});

// Combine conditions
allConditions(
  makeUrlCondition('*example.com*'),
  makeUrlCondition('*/checkout*')
); // Both must match

anyCondition(makeUrlCondition('*/cart*'), makeUrlCondition('*/checkout*')); // Either matches

notCondition(makeUrlCondition('*/admin*')); // Negation
```

## Page Trigger Lifecycle

### The Guarantee

When navigation is detected:

1. **Action is signaled to stop** (AbortController.abort())
2. **Wait for action to finish** (up to 10 seconds for graceful cleanup)
3. **Only then start waiting for page load**

This ensures:

- No DOM operations on stale/loading pages
- Actions can do proper cleanup (clear intervals, save state)
- No race conditions between action and navigation

## Action Context API

When your action is called, it receives a context object with these properties:

```javascript
commander.pageTrigger({
  name: 'my-trigger',
  condition: makeUrlCondition('*/checkout*'),
  action: async (ctx) => {
    // Current URL
    ctx.url; // 'https://example.com/checkout'

    // Trigger name (for debugging)
    ctx.triggerName; // 'my-trigger'

    // Check if action should stop
    ctx.isStopped(); // Returns true if navigation detected

    // Throw ActionStoppedError if stopped (use in manual loops)
    ctx.checkStopped();

    // AbortSignal - use with fetch() or other cancellable APIs
    ctx.abortSignal;

    // Safe wait (throws if stopped during wait)
    await ctx.wait(1000);

    // Safe iteration (checks stopped between items)
    await ctx.forEach(items, async (item) => {
      await ctx.commander.clickButton({ selector: item.selector });
    });

    // Register cleanup (runs when action stops)
    ctx.onCleanup(() => {
      console.log('Cleaning up...');
    });

    // Commander with all methods wrapped to throw on stop
    await ctx.commander.fillTextArea({ selector: 'input', text: 'hello' });

    // Raw commander (use carefully - does not auto-throw)
    ctx.rawCommander;
  },
});
```

For trace budgets/privacy, persistent session adoption and heartbeats, CDP
`noDefaults`, overlay reporting, and the `readyOn`/`concurrency` trigger migration,
see [trace and session hardening](https://github.com/link-foundation/browser-commander/blob/f5e426d6933c681189c4989bac182a1558d8edb8/docs/trace-session-hardening.md).

## Profiles

`userDataDir` keeps a profile; without it each launch gets a fresh temporary
profile that `close()` deletes. Keep in mind that
a profile directory is permanent storage: all cookies, session ones included, survive restarts.
Session cookies (no expiry date, the kind most logins set) are kept by the
browser's own encrypted cookie store, never in a plaintext file:

```javascript
import { launchBrowser } from 'browser-commander';

const first = await launchBrowser({ userDataDir: './profile' });
await first.page.goto('https://example.com/login'); // sets a session cookie
await first.close();

const second = await launchBrowser({ userDataDir: './profile' });
// Still logged in: second.keepSessionCookies is true and one tab is open.
```

- `keepSessionCookies` (default `true` with a `userDataDir`) starts Chromium
  with `--restore-last-session`; `false` lets it delete session cookies at
  startup.
- `restoreTabs: true` reopens the last session's tabs instead of deleting them
  before launch.
- It works in `launchBrowser` (every engine and `launch` mode),
  `connectOrLaunch`, `launchRealBrowser`, `launchWebDriver` and the CLI
  (`--keep-session-cookies`, `--no-keep-session-cookies`, `--restore-tabs`).
- Firefox under the selenium engine starts with `browser.startup.page = 3`
  ("Open previous windows and tabs") and its restored tabs are closed after
  launch.
- Headless Playwright uses the full Chromium build (`channel: 'chromium'`),
  because chromium-headless-shell deletes session cookies at startup.
- Results report `keepSessionCookies` and `warnings`. Safari (safaridriver has
  no profile directory), an attached browser and an explicitly selected
  headless shell return `{ item: 'keepSessionCookies', reason, detail }`.
- A temporary profile gets no extra switch unless you set the option.

Apps that start Chromium themselves can use the same switches:

```javascript
import { persistentProfileArgs, clearRestoredTabs } from 'browser-commander';

await clearRestoredTabs('./profile'); // optional: start with one tab
const args = [...persistentProfileArgs(), '--user-data-dir=./profile'];
// persistentProfileArgs({ keepSessionCookies: false }) opts out.
```

See [Browser profile settings](../docs/browser-profile-settings.md#session-cookies-of-a-persistent-profile).

## API Reference

### launchBrowser(options)

```javascript
const { browser, page, close } = await launchBrowser({
  engine: 'playwright', // 'playwright' or 'puppeteer'
  launch: 'real', // 'real' (start the browser itself, attach) or 'engine'
  channel: 'chrome', // or executablePath; default: Chrome for Testing
  headless: false, // Run in headless mode
  userDataDir: undefined, // Keep a profile; default is a fresh temporary one
  restrictions: [], // Opt-in restrictions such as 'no-extensions', 'no-sync'
  slowMo: 0, // Slow down operations (ms)
  verbose: false, // Enable debug logging
  args: ['--no-sandbox'], // Custom Chrome args to append
  storageState: './session-state.json', // Saved cookies and localStorage, as a path or object
  interruption: 'managed', // 'caller' leaves Ctrl+C (SIGINT) to your own handler
});
```

With Playwright, `browser` is the attached browser's default context, so
`browser.pages()`, `browser.newPage()` and `browser.close()` work as they did
with the persistent context. `close()` (and `browser.close()`) closes the
browser and deletes a temporary profile. The result also carries `launch`,
`userDataDir`, `temporaryProfile` and the exact `args` the browser was started
with.

#### Chrome for Testing by default

See [Chrome for Testing by default](../docs/chrome-for-testing.md) for the
download each engine starts, its matching ChromeDriver and the Ubuntu sandbox
note.

Without `channel` or `executablePath`, a launch starts Chrome for Testing - the
one Playwright or Puppeteer downloaded, or else another build in its download
cache (`ms-playwright`, moved by `PLAYWRIGHT_BROWSERS_PATH`; `~/.cache/puppeteer`,
moved by `PUPPETEER_CACHE_DIR`), newest first; Selenium tries both caches, then
Selenium Manager's - never your own Google Chrome. Chrome for Testing is an app of
its own (`com.google.chrome.for.testing` on macOS), so the Dock icon, new tabs
and links opened from other apps keep going to your Chrome. Without it the
launch fails and names the install command (`npx playwright install chromium`,
`npx puppeteer browsers install chrome`) and `channel: 'chrome'`, which starts
the installed Google Chrome instead. It is never a silent fallback.

A Chrome for Testing launch gets the `chrome-for-testing` restriction preset
before your own `restrictions`: `no-chrome-for-testing-infobar`
(`--test-type=gpu`, the only value that hides the "Chrome for Testing is only
for automated testing" bar) and `mock-keychain` (`--use-mock-keychain`, no
keychain prompt at each start). Other browsers get nothing. `defaultRestrictions`
replaces that choice (`[]` opts out) and the result reports what was applied:

```javascript
import { isChromeForTesting, launchBrowser } from 'browser-commander';

const { defaultRestrictions, close } = await launchBrowser({});
console.log(defaultRestrictions); // ['no-chrome-for-testing-infobar', 'mock-keychain']
await close();

// Keep the infobar, or start Google Chrome on purpose:
await launchBrowser({ defaultRestrictions: [] });
await launchBrowser({ channel: 'chrome' });
isChromeForTesting(
  '/home/me/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome'
); // true
```

`launchRealBrowser()` and `launchWebDriver()` take the same
`defaultRestrictions`. With the mock keychain, Chrome for Testing cannot decrypt
cookies another Chrome wrote into a copied profile; move logins with
`readBrowserCookies()` or `storageState`, which set cookies through the
browser's cookie API instead.

The `args` option allows passing custom Chrome arguments, which is useful for headless server environments (Docker, CI/CD) that require flags like `--no-sandbox`.

The `storageState` option accepts a Playwright-compatible JSON path or object.
Each engine restores its cookies and origin-specific localStorage before
navigation, including when Playwright uses a persistent context.

### connectBrowser(options)

With Playwright or Puppeteer, connect to an existing Chrome-family browser over
an HTTP or WebSocket CDP endpoint. Exactly one of `cdpEndpoint` and `wsEndpoint`
is required. For Selenium, use an HTTP `cdpEndpoint` or the
[WebDriver server options](https://github.com/link-foundation/browser-commander/blob/main/js/README.md#launchwebdriveroptions--connectwebdriveroptions).
The raw `browser` and `page` work with both the underlying engine API and
`makeBrowserCommander({ page })`.

```javascript
const { browser, page } = await connectBrowser({
  engine: 'playwright',
  wsEndpoint: 'ws://127.0.0.1:9222/devtools/browser/<id>',
  timeout: 30_000,
  seedCookies: [
    { name: 'session', value: 'saved', url: 'https://example.com' },
  ],
});
```

Playwright accepts `timeout` and Puppeteer accepts `protocolTimeout`.
`storageState` can also seed Playwright-compatible cookies and localStorage.
The connector prefers a visible tab, falls back to the first tab, and creates
a page if none exists. Playwright uses the default context. Use `targetId` or
`url` to select a particular existing tab; an unmatched selection throws unless
`fallback: true`.
Other tabs stay open unless you set `singleTab: true`.

The returned `detach()` disconnects Playwright or Puppeteer while leaving the
external browser running. For raw handles, Playwright's `browser.close()`
disconnects, while Puppeteer's `browser.disconnect()` disconnects and
`browser.close()` shuts down Chrome. These are attachment handles;
`launchBrowser()` and `launchRealBrowser()` own the processes they start and
their `close()` shuts those processes down.

#### Attach to hosted Chrome with Playwright

For a hosted browser, set `BROWSER_CDP_URL` to the full `wss://` browser
endpoint supplied by your provider, including any path or query string. For
example, see how to [create a CDP link in Cloudbrowser](https://cloudbrowser.tv/docs/connections).
Use a browser-level CDP endpoint, rather than a page target or a Playwright
protocol endpoint. Install `playwright` alongside `browser-commander`, and
run the following as an ES module (`.mjs`).
Store the endpoint in a secret and keep it out of logs, including raw engine
errors and Playwright protocol/debug logs, which may contain the URL.

```javascript
import { connectBrowser } from 'browser-commander';

const wsEndpoint = process.env.BROWSER_CDP_URL;
if (!wsEndpoint) {
  throw new Error('Set BROWSER_CDP_URL to your hosted browser endpoint');
}

try {
  const { browser, page } = await connectBrowser({
    engine: 'playwright',
    wsEndpoint,
    timeout: 15_000,
  });
  try {
    console.log(await page.title());
  } finally {
    await browser.close();
  }
} catch {
  console.error('Could not attach to or read the hosted browser');
  process.exitCode = 1;
}
```

This reads the selected tab's current title without navigating. A new browser
with no pages gets a blank tab, whose title may be empty. `timeout` bounds the
Playwright connection, rather than the entire script. The generic error also
covers title-reading and disconnect failures without printing the endpoint.
With Playwright, closing this connected client detaches it; it does not stop
the provider's browser. Use the provider's lifecycle controls to stop or delete
the hosted browser when you are done. See the
[shared hosted-browser contract](https://github.com/link-foundation/browser-commander/blob/main/docs/navigation-launch-and-sessions.md#attach-to-a-hosted-browser)
for the Python/Rust options and protocol limitations.

### launchRealBrowser(options)

Start a browser and connect through `connectBrowser()`. Without `channel` or
`executablePath` it starts Chrome for Testing, as `launchBrowser()` does; use
`channel` (`chrome`, `chrome-beta`, `chrome-dev`, `chrome-canary`, `msedge`,
`msedge-beta`, `msedge-dev`, `msedge-canary`, `brave`, or `chromium`) or an
explicit `executablePath` for an installed browser. Without `userDataDir` it
creates a fresh temporary profile that `close()` deletes; it rejects known
default browser-profile paths,
protects its remote-debugging switches, reserves a loopback port (or uses
`remoteDebuggingPort`, never `0`), and returns the spawned `browserProcess`,
`cdpEndpoint`, `remoteDebuggingPort`, `executablePath`, `userDataDir`,
`temporaryProfile` and `args` alongside `{ browser, page, close }`.
`launchAndConnectRealBrowser()` is an alias with identical behavior.
`restrictions` opts into named restrictions, `args`/`extraArgs` append custom
switches, and `env` adds environment variables for the browser process only.

The launch is clean by default, so signing in with a Google account works
(a nonexistent address shows "Couldn't find your Google Account" rather than
"This browser or app may not be secure"). Pass `migrateFrom` to opt into a
read-only migration from an installed browser's main profile before the launch;
the migrated cookies are seeded automatically and the returned session carries a
`migration` report (see `migrateProfile()` below):

```javascript
const session = await launchRealBrowser({
  channel: 'chrome',
  userDataDir, // dedicated; clean by default
  migrateFrom: {
    browser: 'chrome', // chrome | edge | brave | chromium | firefox
    profile: 'Default',
    include: ['cookies', 'bookmarks', 'history', 'passwords', 'preferences'],
    domains: ['npmjs.com', 'github.com'], // optional cookies/history/passwords filter
  },
});
console.log(session.migration.migrated, session.migration.skipped);
```

### detach() / reconnectBrowser(handoff)

For an application that supervises the browser itself, `interruption:
'caller'` keeps Ctrl+C from reaching the launched browser (and its
ChromeDriver), so the application's own SIGINT handler decides what happens.
A real launch can then hand the exact browser and tab to the next run:

```javascript
const session = await launchBrowser({ interruption: 'caller' });
process.on('SIGINT', async () => {
  // The browser keeps running; the hand-off names its instance and tab.
  writeFileSync('handoff.json', JSON.stringify(await session.detach()));
  process.exit(130);
});

// Next run: attach to that exact tab - no launch, no new page, no navigation.
const again = await reconnectBrowser('handoff.json');
await again.close(); // closes the browser and waits for its process to exit
```

`session.handoff()` returns the same JSON-serializable description without
detaching. `reconnectBrowser` throws a `BrowserHandoffError` when the endpoint
now belongs to another browser instance or the tab is gone. See
[embedding: Ctrl+C ownership and browser hand-off](../docs/embedding-and-handoff.md).

### launchWebDriver(options) / connectWebDriver(options)

The same engine is available through `launchBrowser({engine: 'selenium'})` and
`connectBrowser({engine: 'selenium', serverUrl, capabilities})`. The common
launcher defaults to a real Chrome attachment; `launch: 'engine'` enables
ChromeDriver/GeckoDriver-managed Chrome or Firefox launches. Both return a common
page facade plus a raw `driver` and `close()`.

The `selenium` engine drives Chrome or Firefox over W3C WebDriver through
`selenium-webdriver` (an optional peer dependency). `launchWebDriver()` finds a
driver (`driverPath`, then `PATH`, then the Selenium Manager bundled with
`selenium-webdriver`, which downloads a chromedriver/geckodriver matching the
browser), starts it on a reserved loopback port, waits for `/status`, and opens
a session with a fresh temporary profile that `close()` deletes:

```javascript
import { launchWebDriver, makeBrowserCommander } from 'browser-commander';

const { driver, page, close } = await launchWebDriver({
  browser: 'chrome', // or 'firefox'
  headless: false,
  bidi: true, // WebDriver BiDi: console/dialog/network events, preload scripts
  // executablePath, driverPath, userDataDir, args, restrictions, env
});
const commander = makeBrowserCommander({ page }); // commander.engine === 'selenium'

page.on('console', (message) => console.log(message.text())); // needs bidi
await commander.goto({ url: 'https://example.com' });
await commander.fill({ selector: 'input[name="q"]', text: 'hello' });
await commander.click({ selector: 'button[type="submit"]' });
const pdf = await page.pdf({ format: 'A4' }); // W3C Print Page
await close();
```

`page` is a `WebDriverPage`: a Puppeteer-shaped facade over the `driver`
(`evaluate`, `$`, `$$`, `keyboard`, `mouse`, `screenshot`, `pdf`, `cookies`,
`on`), so the rest of Browser Commander runs unchanged. `makeBrowserCommander()`
also accepts a bare selenium `WebDriver` and wraps it. On the adapter
(`createEngineAdapter(page, 'selenium')`), `onConsoleMessage(handler)`,
`onNavigation(handler)`, `onBidiEvent(method, handler)` and
`navigate(url, {wait})` expose BiDi `log.entryAdded` and `browsingContext`
directly; they throw when the session has no BiDi.

Chrome gets the same command line as `launchRealBrowser()`
(`--user-data-dir` and a fixed `--remote-debugging-port`), and every switch
chromedriver would add on its own - `--enable-automation`,
`--remote-debugging-port=0`, `--password-store=basic`, `--test-type=webdriver`
and 16 more - is excluded, so `navigator.webdriver` is `false` headful and
headless. `connectWebDriver({ serverUrl, capabilities })` opens a session on a
server that is already running (a Selenium Grid, a cloud provider); pass
`capabilities: { webSocketUrl: true }` for BiDi. Media emulation, fingerprint
overrides and managed downloads need CDP and throw on this engine; see
[docs/feature-parity.md](https://github.com/link-foundation/browser-commander/blob/main/docs/feature-parity.md#webdriver-engine).

### listBrowserProfiles(options)

Discover profiles for the browsers in the shared catalogue, including Safari.
Pass an optional `browser` to narrow discovery. Each result contains
`{ browser, name, displayName, path, isDefault }`. If Safari's profile catalogue
cannot be read, a `Profiles` entry carries `error` alongside readable profiles.
Protected-file errors retain Full Disk Access instructions; cookie-source
listings preserve the same error even when a domain filter is supplied.

### readBrowserCookies(options)

Read cookies from an installed browser profile and return the exact
`{ name, value, domain, path, expires, httpOnly, secure, sameSite }` shape used by
Playwright and Puppeteer:

```javascript
const cookies = await readBrowserCookies({
  browser: 'firefox',
  profile: 'default-release', // optional; the default profile is selected first
  domainFilter: 'example.com', // optional substring match
  cache: { dir: './private-cookie-cache', ttlMinutes: 30 },
  refresh: false,
});
```

Platform support:

| Browser family                | macOS                                | Linux                                                                       | Windows                                       |
| ----------------------------- | ------------------------------------ | --------------------------------------------------------------------------- | --------------------------------------------- |
| Chrome, Edge, Brave, Chromium | Keychain + AES-128-CBC (`v10`/`v11`) | libsecret/KWallet + AES-128-CBC (`v11`), or the Chromium `v10` fallback key | DPAPI-protected AES-256-GCM key (`v10`/`v11`) |
| Firefox                       | `cookies.sqlite`                     | `cookies.sqlite`                                                            | `cookies.sqlite`                              |

Firefox cookie values are stored directly in its local cookie database. Chromium
database version 24 domain hashes and Chrome's 1601-based timestamps are handled
automatically. Current Windows Chromium can use app-bound `v20` encryption,
which intentionally requires the browser's privileged elevation service and
cannot be decrypted by an ordinary external process. The helper reports that
boundary instead of bypassing it; use a browser-supported export or an existing
Browser Commander storage-state file for those cookies. Set
`ignoreDecryptionErrors: true` only when returning the remaining decryptable
cookies is acceptable.

Treat imported cookies like passwords: keep cache directories private, use a
short TTL, never commit them, and seed only a dedicated automation profile.

### migrateProfile(options)

Copy data from an installed browser's main profile into a dedicated target
profile directory (usually the `Default` folder of a `launchRealBrowser()`
`userDataDir`). This is the same migration `launchRealBrowser({ migrateFrom })`
runs, exposed directly. It is **opt-in and strictly read-only** on the source:
SQLite databases (`History`, `Top Sites`, cookies, Firefox `places.sqlite`) are
copied through the SQLite Online Backup API so a running browser is never
disturbed, and JSON files (`Bookmarks`, `Preferences`) are copied as is.

```javascript
import { migrateProfile } from 'browser-commander';

const report = await migrateProfile({
  from: { browser: 'chrome', profile: 'Default' },
  to: '/path/to/dedicated/User Data/Default',
  targetBrowser: 'chrome', // launching channel, for key derivation
  include: [
    'cookies',
    'bookmarks',
    'history',
    'passwords',
    'preferences',
    'extensions',
  ],
  domains: ['github.com'], // optional cookies/history/passwords filter
});
```

The report is `{ source, target, migrated, skipped, warnings, cookies }`:
`migrated` counts each data class, `cookies` holds the seedable Playwright-shape
cookies, and `skipped`/`warnings` explain everything that could not be migrated
verbatim, for example:

- **DBSC-bound Google cookies** (`__Secure-1PSIDTS`/`3PSIDTS`/`SIDTS`) are
  reported `dbsc-bound`: their Device Bound Session Credentials key cannot leave
  the source profile, so those sessions expire quickly and are not copied.
- **Windows app-bound `v20`** passwords/cookies are reported `app-bound-v20`
  because they require the browser's privileged elevation service.
- **Migrated extensions** are reported `mac-will-not-validate`: Chromium's
  `Secure Preferences` MAC cannot be forged externally, so migrated extensions
  are likely disabled until re-enabled in the browser.
- **Firefox with a primary password** is reported `primary-password-set`.

Data classes: `cookies`, `bookmarks`, `history`, `passwords`, `preferences`,
`extensions` (exported as `ALL_DATA_CLASSES`). Chromium sources
(`chrome`/`edge`/`brave`/`chromium`) re-encrypt passwords with the target
profile's OS-keystore key; Firefox uses its own NSS (`key4.db`) path for
`cookies.sqlite`, `places.sqlite` and `logins.json`.

### openInUserBrowser(url)

Open a URL in the user's own default browser with **no automation** - no CDP,
no dedicated profile, no `navigator.webdriver`. Use it when a consumer only has
to show a page where the user is already signed in (an OAuth consent screen or a
CLI web-login page). It shells out to the platform opener (macOS `open`, Linux
`xdg-open`, Windows `explorer.exe`) after validating the URL:

```javascript
import { openInUserBrowser } from 'browser-commander';

await openInUserBrowser('https://github.com/login/device');
```

Only a browser-safe scheme set is accepted (`http:`, `https:`, `file:`, `ftp:`,
`about:`, `chrome:`, `edge:`, `view-source:`); `validateOpenUrl()` and
`buildOpenCommand()` are exported for callers that want to validate or build the
command separately.

### saveStorageState(page, filePath)

Save the current cookies and localStorage in Playwright's portable storage
state format. The helper supports pages from either engine and also returns the
saved object:

```javascript
const state = await saveStorageState(page, './session-state.json');
```

The `colorScheme` option allows setting the initial color scheme (`'light'`, `'dark'`, or `'no-preference'`) at launch time for screenshot services and testing tools:

```javascript
const { browser, page } = await launchBrowser({
  engine: 'playwright',
  colorScheme: 'dark', // 'light', 'dark', or 'no-preference'
});
```

### commander.emulateMedia(options)

Emulate media features (e.g. `prefers-color-scheme`) for the current page:

```javascript
// Set dark mode
await commander.emulateMedia({ colorScheme: 'dark' });

// Set light mode
await commander.emulateMedia({ colorScheme: 'light' });

// Reset to system default
await commander.emulateMedia({ colorScheme: null });
```

Works with both Playwright (`page.emulateMedia`) and Puppeteer (`page.emulateMediaFeatures`). Can also be used as a standalone function:

```javascript
import { emulateMedia } from 'browser-commander';

await emulateMedia({ page, engine: 'playwright', colorScheme: 'dark' });
```

### makeBrowserCommander(options)

```javascript
const commander = makeBrowserCommander({
  page, // Required: Playwright/Puppeteer page
  verbose: false, // Enable debug logging
  enableNetworkTracking: true, // Track HTTP requests
  enableNavigationManager: true, // Enable navigation events
  overlays: [{ selector: '.consent-close', timeout: 1000 }],
  onOverlayDismiss: (report) => console.log(report.selector, report.status),
});
```

### commander.pageTrigger(config)

```javascript
const unregister = commander.pageTrigger({
  name: 'application-ready',
  readyOn: 'domcontentloaded', // Default: networkidle
  concurrency: 'queue', // Default: skip; also restart
  condition: ({ url }) => url.includes('/application'),
  action: async (ctx) => {
    ctx.checkStopped();
  },
  priority: 0, // Higher runs first
});
```

### commander.goto(options)

```javascript
await commander.goto({
  url: 'https://example.com',
  waitUntil: 'domcontentloaded', // Playwright/Puppeteer option
  timeout: 60000,
});
```

### commander.clickButton(options)

```javascript
await commander.clickButton({
  selector: 'button.submit',
  scrollIntoView: true,
  waitForNavigation: true,
});
```

### commander.fillTextArea(options)

```javascript
await commander.fillTextArea({
  selector: 'textarea.message',
  text: 'Hello world',
  checkEmpty: true,
});
```

### Page Content Extraction

Read the current page without reaching through to the engine-specific page API:

```javascript
const html = await commander.content();
const pageText = await commander.innerText(); // document.body
const mainText = await commander.innerText('main');
const title = await commander.evaluate(() => document.title);
const total = await commander.evaluate((a, b) => a + b, 2, 3);
```

The existing options-object form of `evaluate` remains supported:

```javascript
const total = await commander.evaluate({
  fn: (a, b) => a + b,
  args: [2, 3],
});
```

### Keyboard Interactions

```javascript
import { pressKey, typeText, keyDown, keyUp } from 'browser-commander';

// Press a single key
await pressKey({ page, engine: 'playwright', key: 'Escape' });
await pressKey({ page, engine: 'playwright', key: 'Enter' });
await pressKey({ page, engine: 'playwright', key: 'Tab' });

// Type text
await typeText({ page, engine: 'playwright', text: 'Hello World' });

// Hold and release modifier keys
await keyDown({ page, engine: 'playwright', key: 'Control' });
await keyUp({ page, engine: 'playwright', key: 'Control' });
```

### Managed Downloads

A download that only exists while the browser is open is not a download. Ask for
`downloads` at any entry point - `launchBrowser()`, `connectBrowser()`,
`launchRealBrowser()` or `commander.configureDownloads()` - and the manager owns
the file from then on:

```javascript
const { commander, downloads } = await launchBrowser({
  downloads: { directory: '/tmp/reports', conflict: 'rename' },
});

// capture() starts listening before the action runs, so a download that
// finishes in 5ms cannot slip past the registration.
const artifact = await downloads.capture({
  action: () => commander.clickButton({ selector: '#export' }),
  filename: 'q3-report.pdf', // the page's UUID name gets the caller's name
  timeout: 30000,
});

console.log(artifact.path, artifact.bytes, artifact.checksum);

await commander.destroy();
// The file is still there: it outlives the page, the context and the browser.
```

`downloads.on(DOWNLOAD_EVENT.COMPLETED, ...)` observes every download in the
session, including one a person started by hand in a visible browser, and each
download is reported exactly once whether it was captured or merely observed. A
failed or cancelled download raises the failure rather than returning a path.

### Portable Traces

See [capture, debugging and reusable sessions](https://github.com/link-foundation/browser-commander/blob/main/docs/capture-and-debugging.md)
for screenshots, recordings, full/text DOM links, network/HAR, rotation,
persistent browsers, early trigger readiness and engine capability limits.

JavaScript commanders and browser launches leave recording off by default and
support navigation in a read-only cwd. Request `debug: true`, `debug: { output }`
or `BROWSER_COMMANDER_DEBUG=1` for complete capture; an output hint alone does not
enable recording. `debug: false` or `BROWSER_COMMANDER_DEBUG=0` overrides automatic
capture. Explicit trace APIs remain available.

Use `debug: { directory: '/owned/evidence', retain: false }` for a private unique
session child with finite data/duration limits and cleanup on teardown. Await
`commander.ready` before using its raw page; `commander.tracePath` exposes the
recording path. Await `commander.destroy()` or launch `close()` in `finally`.
`stopDebug({ discard: true })` removes only a managed child; recordings are
retained by default. See the guide above for migration from 0.30.x, limits and
application-owned signal handling.

`startTrace()` records a session into a schema-versioned bundle any of the three
languages can read - the manifest, an ordered NDJSON timeline, per-checkpoint
DOM snapshots and the mutation batches between them:

```javascript
import { startTrace, readTrace, writeTraceViewer } from 'browser-commander';

const trace = await startTrace({
  commander,
  output: '/tmp/traces/checkout',
  mode: 'continuous', // keeps DOM mutations between checkpoints
  privacy: { redact: [/password/i, /token/i] },
});

await commander.goto({ url: 'https://example.com/checkout' });
await trace.checkpoint('cart');
await commander.clickButton({ selector: '#pay' });
await trace.checkpoint('paid');

const { path } = await trace.stop();
const bundle = await readTrace(path);
await writeTraceViewer(bundle, '/tmp/traces/checkout/viewer.html');
```

Redaction runs before anything reaches disk, and a run cut short by a closed
page or a size limit still leaves a readable partial trace. In `continuous`
mode the observers are reinstalled from an init script before the page's own
code runs, so a trace keeps recording across navigations, SPA route changes and
same-document updates, and it records what a person cannot see in the DOM -
typing, checking, selecting, focus and scroll - as semantic live-state records
(issue #93). `initialCheckpoint` (on by default) captures the page as it was
before the first action, so the first interval has a base to replay onto. The
viewer seeks, diffs and replays the captured DOM with scripts and network
disabled; it is a diagnostic replay of what was recorded, not a pixel-accurate
re-execution of the session.

#### Links Notation Export

The bundle stays authoritative, and `writeTraceLinks()` writes a second,
portable view of it for tools that keep semantic, actor-aware histories - audit
graphs, agent memory, cross-run diffing (issue #94):

```javascript
import { readTrace, writeTraceLinks } from 'browser-commander';

const trace = await readTrace('./run.bc-trace');
await writeTraceLinks(trace, './run.lino', {
  include: ['timeline', 'checkpoints', 'control-diffs'],
});
```

A long-lived agent can have the same export written as the run happens, so a
process that is killed still leaves everything it had recorded:

```javascript
const trace = await commander.startTrace({
  output: './run.bc-trace',
  links: { output: './run.lino' },
});
// trace.links === './run.lino'
```

One link per line: one `(timeline: ...)` link per ordered event carrying its
sequence, time, kind, owner ids, actor, action, target and outcome; one
`(checkpoint: ...)` link naming its HTML, state and screenshot members by their
path inside the bundle; one `(control-diff: ...)` link per control that changed
between two checkpoints, with `path`, `before`, `after` and who changed it.
Dropped and partial records are written as such rather than left out, no binary
content is ever copied into the export, and redaction is whatever the bundle
already decided - the export only reads what was written there. The
representation is pinned by a cross-language golden test and parsed with
[`links-notation`](https://www.npmjs.com/package/links-notation) 0.31.8, 0.32, 0.33,
0.34 and 0.36. See the [trace dialect](../docs/capture-and-debugging.md#trace-links-dialect)
for field scope and validation.
`experiments/trace-links-export.mjs` records a real run and parses its export
from Python.

### Truthful Click Results

`clickElement()` reports what was observed, not what was attempted:

```javascript
const result = await clickElement({
  page,
  engine,
  locatorOrElement: '#submit',
});

result.status; // 'succeeded' | 'failed' | 'timed_out' | 'interrupted' | 'unverified'
result.effect; // 'confirmed' | 'not-observed' | 'contradicted'
result.evidence; // why status and effect say what they say
result.clicked; // still here: whether the click reached the element
result.verified; // still here, now derived from effect === 'confirmed'
```

The `scroll` axis (`auto`, `preserve`, `none`) replaces the deprecated
`noAutoScroll` flag. `scroll: 'none'` never scrolls: on an engine that cannot
deliver a click without scrolling it throws `ScrollConstraintError` naming the
alternatives, rather than scrolling the page and reporting success.

### commander.destroy()

```javascript
await commander.destroy(); // Stop actions, cleanup
```

## Best Practices

### 1. Use ctx.forEach for Loops

```javascript
// BAD: Won't stop on navigation
for (const item of items) {
  await ctx.commander.click({ selector: item });
}

// GOOD: Stops immediately on navigation
await ctx.forEach(items, async (item) => {
  await ctx.commander.click({ selector: item });
});
```

### 2. Use ctx.checkStopped for Complex Logic

```javascript
action: async (ctx) => {
  while (hasMorePages) {
    ctx.checkStopped(); // Throws if navigation detected

    await processPage(ctx);
    hasMorePages = await ctx.commander.isVisible({ selector: '.next' });
  }
};
```

### 3. Register Cleanup for Resources

```javascript
action: async (ctx) => {
  const intervalId = setInterval(updateStatus, 1000);

  ctx.onCleanup(() => {
    clearInterval(intervalId);
    console.log('Interval cleared');
  });

  // ... rest of action
};
```

### 4. Use ctx.abortSignal with Fetch

```javascript
action: async (ctx) => {
  const response = await fetch(url, {
    signal: ctx.abortSignal, // Cancels on navigation
  });
};
```

## Extensibility / Escape Hatch

`browser-commander` cannot anticipate every browser API. When you need an API that is not yet supported, you can access the raw underlying engine objects directly as an **official extensibility escape hatch**.

### Using `commander.page` for engine-specific APIs

`makeBrowserCommander` exposes `commander.page` — this is the **raw Playwright or Puppeteer page object**, not a wrapper. Use it directly for APIs browser-commander doesn't yet support:

```javascript
const { browser, page } = await launchBrowser({ engine: 'playwright' });
const commander = makeBrowserCommander({ page });

// Access engine-specific API via commander.page
// Example: PDF generation (issue #35)
const pdfBuffer = await commander.page.pdf({
  format: 'A4',
  printBackground: true,
  margin: { top: '1cm', right: '1cm', bottom: '1cm', left: '1cm' },
});

// Example: Color scheme emulation (issue #36)
await commander.page.emulateMedia({ colorScheme: 'dark' });

// Example: Keyboard interactions (issue #37)
await commander.page.keyboard.press('Escape');

// Example: Dialog handling (issue #38)
commander.page.on('dialog', async (dialog) => {
  await dialog.dismiss();
});
```

### Using `launchBrowser` raw return values

`launchBrowser()` returns the raw `{ browser, page }` objects from the underlying engine. You can use these directly:

```javascript
const { browser, page } = await launchBrowser({ engine: 'playwright' });

// Use raw page directly for engine-specific APIs
await page.pdf({ format: 'A4' });

// Or create a commander for the unified API
const commander = makeBrowserCommander({ page });
```

### No more `_page` hacks

If you previously used `page._page || page` to access the raw page, replace it with `commander.page`:

```javascript
// BEFORE (fragile hack):
const rawPage = page._page || page;
await rawPage.pdf({ format: 'A4' });

// AFTER (official API):
await commander.page.pdf({ format: 'A4' });
```

This is the **official extensibility mechanism** while awaiting browser-commander to add first-class support for these APIs. Please [report missing APIs](https://github.com/link-foundation/browser-commander/issues) so they can be added.

## Command Line

The package installs a `browser-commander` command. The Rust and Python packages ship the same command, and the contract all three follow is [docs/cli-and-bridge.md](https://github.com/link-foundation/browser-commander/blob/main/docs/cli-and-bridge.md). Every command prints exactly one JSON document to stdout. The exit code is `0` on success and `1` on error. `doctor` exits `2` when it finds an unlisted difference, and a usage error exits `64`.

```bash
npx browser-commander version
npx browser-commander goto https://example.com --headless

# Keep one browser running and drive it from later commands
npx browser-commander launch --keep-open &
npx browser-commander fill '#q' 'hello' --cdp-endpoint http://127.0.0.1:9222
npx browser-commander eval 'document.title' --cdp-endpoint http://127.0.0.1:9222

# Run a JSON command script (see tests/cli-contract/basic.json)
npx browser-commander run script.json --engine puppeteer

# JSON-RPC 2.0 over stdin/stdout, one message per line
echo '{"jsonrpc":"2.0","id":1,"method":"version"}' | npx browser-commander serve --stdio
```

The other commands are `open`, `click`, `screenshot`, `pdf`, `trace start|stop|view`, `cookies import`, `profile migrate` and `doctor`. Use the `=` form for values that start with `--`, for example `--arg=--lang=de`.

`serve --stdio` exposes the high-level methods (`session.launch`, `page.goto`, …). It also exposes generic handle methods (`handle.root`, `handle.call`, `handle.get`, `handle.describe`, `events.subscribe`, …), which reach public Playwright, Puppeteer, and Selenium methods and constructors. The Rust and Python ports use this bridge for the engines they do not implement natively.

For raw Chrome DevTools Protocol access from JavaScript, `createCdpSession(page)` (or `commander.createCdpSession()`) returns the same `send`/`on`/`once`/`off`/`detach` surface for Playwright and Puppeteer pages.

## Debugging

Enable verbose mode for detailed logs:

```javascript
const commander = makeBrowserCommander({ page, verbose: true });
```

## Architecture

See [src/ARCHITECTURE.md](src/ARCHITECTURE.md) for detailed architecture documentation.

## License

[UNLICENSE](../LICENSE)

See [navigation budgets, launch diagnostics, reusable helpers and sessions](https://github.com/link-foundation/browser-commander/blob/main/docs/navigation-launch-and-sessions.md) for the shared API contracts and engine limitations.
