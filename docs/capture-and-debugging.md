# Capture, debugging and reusable sessions

The screenshot facade returns bytes and optionally writes those bytes to `path`.
Use `selector` (or an engine element in JS/Python), `clip`, or `fullPage`, one at
a time. PNG is the default; JPEG/WebP quality is 0–100. Unsupported engine
options raise `UnsupportedCaptureError` in JS/Python or `EngineError::Unsupported`
in Rust. No option silently changes the requested output format.

```js
const png = await commander.screenshot({
  selector: '#application',
  format: 'png',
  scale: 'css',
  hideScrollbars: true,
  hideCaret: true,
  disableAnimations: true,
  waitForFonts: true,
});
const recording = await commander.startRecording({
  output: './application.webm',
  format: 'webm',
  fps: 10,
  size: { width: 640, height: 480 },
  maxDurationMs: 30_000,
});
// Drive the existing page.
const movie = await recording.stop(); // repeated stops share the result
```

Run [the complete recording example](../examples/capture-session.mjs) to capture
a short GIF from an existing commander page.

## Stable viewport capture in a visible browser

Use `commander.screenshot({ stableViewport: true })` (Python
`ScreenshotOptions(stable_viewport=True)`, Rust `stable_viewport: true`, CLI
`screenshot viewport.png --stable-viewport`) to capture the current view.
Chromium first uses [CDP view capture](https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-captureScreenshot)
with `fromSurface:false` and `captureBeyondViewport:false`. Headless Chromium's
`Unable to capture screenshot` error falls back to viewport capture; non-CDP
Firefox/BiDi, WebDriver and explicit engine viewport emulation use their engine's
viewport screenshot. Chromium native-view capture bypasses emulated pixel density,
so emulated viewports use that fallback to preserve image dimensions. Other errors
propagate and CDP sessions always detach. Native Rust's Chromium fallback sends
surface capture directly without activating the page. Native Rust stable capture
supports device scale; CSS scale fails explicitly. JS stable JPEG CSS scaling
also fails explicitly on the CDP path; PNG/WebP resizing happens after capture.

This mode never requests scrolling, viewport resizing, tab activation or a
full-page fallback. It rejects selector/element/clip/full-page, transparency and
visual clean-capture options because these may alter the visible page. Awaiting
fonts remains available. It cannot prevent a page's own animation or guarantee
the absence of all platform-specific compositor behavior.

`fullPage` uses the engine's full-page pipeline, which may change compositor or
viewport state temporarily in a watched window. Unchanged JavaScript scroll and
viewport geometry does not prove unchanged displayed pixels. For a visible
session, capture separate stable views after normal application scrolling;
BrowserCommander does not introduce hidden scroll-to-top/resize transitions.
See [the downstream report](https://github.com/link-foundation/browser-commander/issues/142#issuecomment-6097318324).
The bounded `experiments/issue-146/watch-viewport.py` CI regression samples 120
displayed frames independently of the capture API and samples intermediate
geometry around four captures after animated scrolling. Linux/Xvfb passed with
zero changed displayed samples; the reported macOS transient is unconfirmed.

Python exposes `ScreenshotOptions`, `screenshot`, `start_recording` and
`encode_animation` from `browser_commander`; option names use snake_case.

```python
from browser_commander import ScreenshotOptions, screenshot, start_recording
image = await screenshot(page, options=ScreenshotOptions(selector="#application"))
recording = await start_recording(page, format="gif", fps=5, max_frames=20)
animation = await recording.stop(path="application.gif")
```

Rust exposes `capture::{ScreenshotOptions, screenshot, RecordingOptions,
start_recording, encode_animation}` and `EngineAdapter::screenshot_with_options`.
The legacy no-options adapter screenshot method remains available.

```rust
use browser_commander::capture::{screenshot, ScreenshotOptions};
let bytes = screenshot(page.as_ref(), &ScreenshotOptions {
    selector: Some("#application".into()),
    ..Default::default()
}).await?;
```

## Engine capabilities

| API/engine              | Screenshot                                                                     | Clean capture / CSS scale                                                        | Session movies                                                                               |
| ----------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| JS Playwright           | PNG/JPEG native, WebP library encoding; element/clip/full page                 | Native capture styles and scale; fonts can be awaited                            | Bounded sampling, browser WebM/MP4 when its MediaRecorder supports them                      |
| JS Puppeteer            | PNG/JPEG native, WebP library encoding; element/clip/full page                 | Temporary styles with finally cleanup; PNG/WebP CSS scaling                      | Bounded sampling and browser MediaRecorder                                                   |
| JS Selenium/Safari      | Viewport/element capture; advanced native capture requires BiDi                | Capability errors for unavailable operations; no transparency fallback           | Frame sampling; codec-dependent MediaRecorder or explicit unsupported error                  |
| Python Playwright       | PNG/JPEG native, WebP through Pillow                                           | Capture styles, scale and fonts                                                  | GIF/APNG/WebP, browser WebM/MP4                                                              |
| Python Puppeteer bridge | Typed native screenshot options; WebP through Pillow                           | Temporary styles; PNG/WebP CSS scaling                                           | Image/frame recording where adapter support is available; unavailable movies fail explicitly |
| Python Selenium         | Viewport/element/clip; PNG/JPEG/WebP through Pillow                            | CSS scaling; unsupported clean/full-page/alpha options fail explicitly           | Image/frame sampling; movies explicitly unsupported                                          |
| Rust Chromiumoxide      | Native PNG/JPEG/WebP, element clip/full page/PNG alpha                         | CSS scale with clip; clean styles and unclipped CSS scale explicitly unsupported | Image/frame recording; browser WebM/MP4 when supported                                       |
| Rust native Playwright  | PNG/JPEG; other capabilities checked explicitly                                | Native screenshot protocol options; WebP explicitly unsupported                  | Frame sampling and browser codec-dependent movies                                            |
| Rust Node bridge        | Native PNG/JPEG options and stable view capture; WebP explicitly unsupported   | Playwright protocol styles; Puppeteer clean/CSS scale explicitly unsupported     | Frame recording and browser codec-dependent movies                                           |
| Rust native WebDriver   | PNG through the default typed adapter; advanced options explicitly unsupported | Explicit capability errors                                                       | Frame fallback; unavailable codecs explicitly unsupported                                    |

GIF/APNG/animated WebP encode in process: gifenc/UPNG/webp-wasm in JS, Pillow
in Python and native gif/png/image codecs in Rust. Rust animated WebP is lossless;
lossy quality requests are explicit unsupported errors. Palette/dither controls
apply to GIF; unsupported codec controls are rejected. Frame limits default to
1000 frames, 64 MiB compressed frame data and a 60-second recording. Encoders
also bound dimensions and decoded memory. FPS is the requested sampling rate;
slow engine screenshots can reduce the actual capture rate.

MOV requires an explicitly selected ffmpeg backend in the shared JS API/CLI;
Python's native movie API reports it unsupported. No external binary is needed
for GIF/APNG/WebP or a browser-supported WebM/MP4. Playwright context video alone
would require closing an existing context to flush it, so session recording uses
frame sampling without replacing the caller's page/context.

Captures never add live highlight, cursor or outline markers. The encoder canvas
is detached from the DOM. Clean-capture options are opt-in and temporary;
unsupported options fail explicitly. Viewer outlines belong only to the offline
viewer. Capturing does not opt into a recording-only action overlay.

## Persistent browser and tab selection

```js
import { connectOrLaunch, makeBrowserCommander } from 'browser-commander';
const session = await connectOrLaunch({
  userDataDir: './automation-profile',
  remoteDebuggingPort: 9322,
  idleTimeoutMs: 30 * 60_000,
});
const commander = makeBrowserCommander({ page: session.page, session });
await commander.reusePage(); // remembered target
await commander.destroy();
await session.detach(); // disconnect controller; browser/watchdog survive
// await session.close(); // terminate this owned browser instead
```

Python uses `connect_or_launch` and `PersistentSession` with `LaunchOptions`.
Rust provides `browser::persistent_session::PersistentOptions` and
`connect_or_launch`. Python/Rust persistence uses the companion npm watchdog;
native APIs reject unsupported persistent engines. Use a dedicated profile and
fixed port. Metadata is private, ownership checked, atomically updated and
guarded by a lease. JS/Python commander actions refresh activity; direct Rust
adapter users should call `session.touch()` for long-running work.

`connectBrowser` accepts `targetId`, `url` and `singleTab` (snake_case in
Python/Rust). JS accepts a string, regex or predicate URL matcher; Python also
accepts compiled patterns/callables; Rust uses exact strings. Explicit selectors
take precedence; a missing selector is an error. Persistent sessions remember
the automation target. Otherwise foreground detection disables focus emulation
before sampling. If visibility cannot identify a foreground page, the engine's
first page is the fallback; its order does not identify the active tab. Use an
explicit selector or a persistent session for reliable reconnection. Other tabs
are closed only when `singleTab` is requested.

## Debugging and continuous traces

JavaScript `makeBrowserCommander({ page })` and `launchBrowser()` leave recording
off by default, across all supported engines. Ordinary navigation creates no
trace directory, opens no recording files and installs no capture scripts, so a
read-only working directory is supported. `tracePath` is `null` when recording is
off. Python/Rust trace APIs also require an explicit recording request.

### Migration from JavaScript 0.30.x

To preserve 0.30.x automatic capture, request `debug: true`, a debug object, or
`BROWSER_COMMANDER_DEBUG=1`. `debug: true` retains the complete recording under
`./browser-commander-traces/<time>-<pid>-<session-id>`. `debug: { output }`, a
top-level `output`, or `BROWSER_COMMANDER_TRACE` selects an output path only after
recording is enabled; an output hint alone never enables it. For read-only
deployments and tests, use an absolute managed directory as shown below.

`debug: false` and `BROWSER_COMMANDER_DEBUG=0` override all automatic recording
requests and output settings. A launch opt-out carries over to a default commander
on that page; an explicit debug option enables it again unless the environment
opt-out applies. A default commander adopts a launched page's explicitly enabled
recording. Creating it with `debug: false` stops that recording. Explicit
`startTrace()` and `startRecording()` remain available with debug disabled.

### Managed storage and recording ownership

```js
const launched = await launchBrowser({
  debug: {
    directory: '/application-data/evidence',
    retain: false,
    maxDurationMs: 60_000,
    limits: { maxBundleBytes: 8 * 1024 * 1024 },
  },
});
const commander = makeBrowserCommander({ page: launched.page });
try {
  await commander.goto({ url: 'https://example.com' });
  // Await commander.ready before driving the raw page directly.
} finally {
  try {
    await commander.destroy();
  } finally {
    await launched.close();
  }
}
```

`debug.directory` creates a fresh private `session-*` child below that root;
`tracePath` exposes its absolute path, logged once to stderr. Launch and commander
share the recording and its retention policy. The default managed limits are
8 MiB of bundle data, 1 MiB per resource and 60 seconds of capture. The recorder
stops at the duration limit; exceeding the data limit drops records and marks
the manifest partial. These are data budgets: manifest metadata, optional HAR,
viewer/export overhead and filesystem allocation add storage beyond that number.
Managed mode disables automatic rotation and the `trace.lino` side export;
`limits.rotate`, `links` exports, external HAR paths and simultaneous `debug.output`
are rejected before writing. Network metadata remains captured, with HAR off
unless explicitly requested. Managed byte and duration limits must be finite
positive integers. Explicit `startTrace()` or `debug.output` retains the existing
rotation and Links export APIs when those capabilities are needed.

`retain` defaults to `true`: stopping finishes files and leaves them for the
caller to review, archive or remove. `retain: false` deletes only the generated
child after stopping, including when finalization fails. It requires managed
mode; caller-supplied `output` directories are never automatically removed.
Failed managed startup removes its unfinished child and detaches capture
listeners. Runtime recording failures are reported to stderr; invalid managed
configuration rejects `commander.ready` or `launchBrowser()`.

`await commander.stopDebug()` or `await launched.stopDebug()` stops capture
without closing the browser. `stopDebug({ discard: true })` deletes a managed
child; `stopDebug({ discard: false })` retains it even with `retain: false`.
The first successful stop request determines retention; repeated calls share
its result. A retained recording becomes the caller's cleanup responsibility.
`commander.destroy()`, launch `close()`/`detach()`, and browser `close()` also stop
debug recording. Always await teardown in `finally`, including after failed
navigation. Teardown does not close a raw page supplied to a commander.

Applications own signal handlers. The debug recorder installs no global signal
or exit handlers; handlers should stop accepting work, await recording/commander
teardown and then close or detach the owned browser. Register handlers with
`process.on` and keep them installed through teardown: browser process dependencies
may also forward SIGINT and inspect other registered handlers before exiting. Run
[the managed recording example](../examples/managed-debug-session.mjs) with an
absolute evidence directory; `--wait-for-signal` demonstrates awaited cleanup on
SIGINT/SIGTERM. SIGKILL, crashes and power loss cannot run asynchronous cleanup;
the application must sweep abandoned children in its evidence root. Retained
sessions also need an application-wide retention/storage policy: per-session
bounds do not limit the number of runs.

Plain `startTrace({ page, output })` defaults to continuous DOM changes, an initial
snapshot, live state, console/errors, actions and network request/response metadata
with HAR. `<output>/trace.lino` contains inline HTML snapshots, incremental DOM
changes, actions and network records. Use
`links: { output: './run.lino', dom: 'text' }` for a smaller text-oriented export,
or `links: false` to disable the export. `network: false` and `mode: 'checkpoints'`
narrow an explicit trace; an
explicit checkpoint trace has no automatic initial snapshot. Network bodies are
opt-in (`network: { bodies: true }`) and use the existing field-name redaction.

Trusted clicks, pointer presses, non-text keys such as Enter/Escape, form submits
and context menus are timeline interactions with `source: 'user'`. Targets carry
a selector path, role, accessible-name description and visible text. Action records
never read text-control values or contenteditable text. Selector/pattern privacy
also applies to their descriptions. Commander method records use
`source: 'commander'`; their engine input on the same target is suppressed to avoid
duplicate user actions. Input through raw engine APIs is trusted and is recorded
as user input. DOM events cannot distinguish a physical click from an engine click
on the same target during an overlapping commander call. Unrelated manual actions
continue to record while automation waits.

User listeners cover existing frames and future navigations, including composed
events from open shadow roots. Playwright/Puppeteer bindings deliver actions
immediately; engines without bindings use a bounded polling queue and preserve the
event's original timestamp. `events: false` or an events list without `interaction`
disables action recording. Queues default to 5,000 entries (configurable through
`limits.maxQueuedUserActions`), and existing DOM/resource/bundle limits and
continuous rotation still apply. Startup failures are reported to stderr and do
not prevent browser use. Engines without tracing capabilities need a supported
engine to record a session.

Python continues to use explicit `debug: { output }`/`BROWSER_COMMANDER_TRACE`, and
Rust uses `TraceOptions::debug` and explicit traced interactions. Their commander
records carry the same `source: 'commander'` field for portable trace conformance.

For explicit JS tracing:

```js
const trace = await commander.startTrace({
  output: './run.bc-trace',
  mode: 'continuous',
  links: { output: './run.lino', dom: 'text' }, // or 'full'
  network: {
    resourceTypes: ['document', 'xhr', 'fetch'],
    urlPattern: '/api/',
    bodies: true,
    maxBodyBytes: 64 * 1024,
    har: true,
  },
  dom: { ignoreSelectors: ['iframe', '[id^="adfox"]'] },
  limits: { rotate: { maxBytes: 32 * 1024 * 1024, maxSegments: 4 } },
  gzip: true,
  // video: { format: 'webm', fps: 5 },
});
await trace.stop();
```

Network events require event support: JS Playwright/Puppeteer and available BiDi
events, Python Playwright, and native Rust Chromiumoxide. Unsupported native
network engines report capability errors. Credentials in cookie/authorization/
proxy-authorization/set-cookie headers are redacted by default. Bodies are limited
to document/xhr/fetch, bounded by bytes and deadlines. HAR derives from the same
events. Selector privacy also applies inside open shadow roots, including on
Trusted Types pages.

Python rotation uses the same `limits.rotate` keys and `limits.gzip`; Rust uses
`start_rolling_trace`/`RotationOptions` and `TraceOptions.gzip`. Rolling directories
contain `segments.json` and complete per-segment bundles, each with its own
links/HAR. Reader, summarize and render APIs accept the rolling directory.
Retention deliberately removes the oldest segments. A byte cap may drop an
individual oversized checkpoint; manifests report dropped/truncated capture.

## Readiness and interactions

`pageTrigger({ readyOn: 'domcontentloaded', concurrency: 'skip', condition,
action })` starts before network idle; other levels are `urlchange`, `load` and
the compatible default `networkidle`. Use `networkIdleTimeout` to configure
the navigation manager. Readiness waits accept the same `readyOn` values.
`restart` signals the old action to stop and awaits its completion before
starting the next handler. Actions should honor `ctx.isStopped()`.

`count({ selector, visible: true })` filters by rendered bounds and computed
visibility. Configure `overlays: ['#cookie-accept']` on a JS/Python commander
to click only known visible dismiss controls before interactions, or call
`dismissOverlays`/`dismiss_overlays` explicitly. Rust exposes
`interactions::dismiss_overlays(adapter, selectors)` for use before an action.
Navigation during an element wait
is distinguished from an ordinary timeout: click returns interrupted/navigated;
shared waits can raise navigation interruption or return null/false when allowed.

## Shared CLI

These commands work through the JS, Python and Rust CLIs:

```sh
browser-commander screenshot application.webp --selector '#application' --format webp --quality 80 --scale css --url https://example.com
browser-commander record start --out application.webm --format webm --fps 10 --max-duration-ms 30000 --url https://example.com
browser-commander record stop --out application.webm
browser-commander gif --frame first.png --frame second.png --out demo.gif --fps 5 --loop 0
browser-commander trace summarize run.bc-trace --from 17:56 --to 17:58 --grep popup
browser-commander trace render run.bc-trace --format gif --fps 5 --scale 0.5 --out run.gif
browser-commander trace render run.bc-trace --format sheet --out run.png
browser-commander launch --keep-open --user-data-dir ./automation-profile --remote-debugging-port 9322 --idle-timeout-ms 1800000
```

`--clip` and `--size` accept JSON objects. `record start` runs until a stop marker
or termination signal; run `record stop` in another process with the same output
path. In `serve --stdio`/`run`, use `record.start` and `record.stop` with a session.
Offline trace render uses checkpoint screenshots; optional trace recording stores
`recording.<format>` alongside them. Movie render launches a temporary headless
Playwright encoder page, or uses the caller's explicit ffmpeg backend.

### Links Notation from the CLI

Export a finished bundle without starting a browser:

```sh
browser-commander trace links --trace run.bc-trace --out page.lino \
  --include trace,checkpoints --dom text
```

`--include` accepts a comma-separated list of `trace`, `timeline`, `checkpoints`
and `control-diffs`. It defaults to all four sections. `--dom full` embeds
checkpoint HTML and DOM mutation records. `--dom text` includes visible text
captured in the bundle as `dom-text` records. For checkpoint text, record the
bundle with `--links-dom text` or the library's `links: { output, dom: 'text' }`
option. Omitting `--dom` writes the selected sections without inline DOM records,
matching `writeTraceLinks`.

To read the file while the trace is recording, start with the live export options:

```sh
browser-commander trace start --out run.bc-trace --url https://example.com \
  --links-out live.lino --links-include trace,checkpoints --links-dom text
```

In another terminal, read `live.lino` and run
`browser-commander trace stop --out run.bc-trace` to finalize the trace and export.
The live export defaults to `DIR/trace.lino`, all sections, and full DOM. Control
diffs, when selected, are appended on stop. Both export commands also accept an
existing directory as the Links Notation output and write `trace.lino` inside it.

For a single text checkpoint after navigation, use:

```sh
browser-commander goto https://example.com --single-tab --links-out page.lino
```

`goto` writes the trace metadata, checkpoint and visible text without taking a
screenshot. Its JSON result includes the path as `links`.

### Trace Links dialect

All three SDKs write version 1 as an ordered stream of records, one per line.
The outer label gives the record type. For example, `(trace: ...)` is the header
and each `(timeline: (trace: trace-1) ...)` is a separate event whose local
`trace` field holds a trace ID. Record types and field names may recur across
lines. Within a record each field name occurs once. A field such as `replay`
can contain multiple values. Preserve record order and read scalar IDs as
data, applying `decodeLinkText` after parsing to reverse trace escapes.
Resolving labels as global IDs would merge unrelated records.

From `js/`, check the shared fixture with the trace-specific policy:

```sh
npm run check:trace
node --test tests/unit/traces/links-compatibility.test.js
```

The checker validates syntax while allowing repeated labels and the compact
one-line layout. The test rejects duplicate fields locally and
decodes and re-encodes the complete export. Keep `duplicate-definition=error`
for documents whose IDs are global.

## Privacy and continuous trace limits

Continuous traces now rotate at the bundle limit and retain all segments unless
`maxSegments` is explicit. Mutation targets are compact identities; snapshot and
interval caps report truncation. See [trace and session hardening](trace-session-hardening.md)
for defaults, structured-body privacy, heartbeat/adoption options, overlay reports,
and the trigger concurrency migration.
