// feature-parity: cli.version@native-typed cli.script@untyped-via-cli cli.serve@untyped-via-cli
import { describe, it } from 'node:test';
import assert from 'node:assert';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

import {
  launchParams,
  parseCommandLine,
  UsageError,
} from '../../../src/cli/args.js';
import { TRACE_STOP_MARKER } from '../../../src/cli/commands.js';
import { EXIT_CODES, runCli } from '../../../src/cli/main.js';
import { runScript } from '../../../src/cli/script.js';
import { writeTraceLinks } from '../../../src/traces/links.js';
import { startTrace } from '../../../src/traces/recorder.js';
import { createFakeDependencies } from '../../helpers/cli-fakes.js';
import {
  createFakePage,
  makeSnapshot,
  useTempTraceDirectory,
} from '../../helpers/trace-fixtures.js';

/** Run the CLI against fakes and collect the printed documents. */
async function cli(argv, { fakes = createFakeDependencies(), ...io } = {}) {
  const documents = [];
  const exitCode = await runCli(argv, {
    stdout: { write: (text) => documents.push(JSON.parse(text)) },
    stdin: new PassThrough(),
    signals: new EventEmitter(),
    dependencies: fakes.dependencies,
    ...io,
  });
  return { exitCode, documents, document: documents.at(-1), ...fakes };
}

async function assertUsageErrors(commands) {
  for (const argv of commands) {
    assert.equal((await cli(argv)).exitCode, EXIT_CODES.USAGE, argv.join(' '));
  }
}

describe('parseCommandLine', () => {
  it('maps profile settings to real-browser launch options', () => {
    const { options } = parseCommandLine([
      'launch',
      '--pref',
      'browser.show_home_button=true',
      '--pref',
      'intl.accept_languages=en-US',
      '--local-state',
      'fre.has_user_seen_fre=false',
      '--default-browser-check',
    ]);
    assert.deepEqual(launchParams(options), {
      preferences: {
        browser: { show_home_button: true },
        intl: { accept_languages: 'en-US' },
      },
      localState: { fre: { has_user_seen_fre: false } },
      defaultBrowserCheck: true,
    });
    assert.throws(
      () => launchParams({ pref: ['__proto__.polluted=true'] }),
      UsageError
    );
  });
  it('parses positionals, kebab-case options and two-word commands', () => {
    assert.deepEqual(
      parseCommandLine([
        'fill',
        '#q',
        'hello',
        '--cdp-endpoint',
        'http://127.0.0.1:9222',
        '--restriction',
        'no-extensions',
        '--restriction',
        'no-sync',
      ]),
      {
        command: 'fill',
        args: { selector: '#q', value: 'hello' },
        options: {
          cdpEndpoint: 'http://127.0.0.1:9222',
          restriction: ['no-extensions', 'no-sync'],
        },
      }
    );
    assert.equal(
      parseCommandLine(['trace', 'view', 'dir']).command,
      'trace view'
    );
  });

  it('throws usage errors for bad command lines', () => {
    for (const argv of [
      [],
      ['--help'],
      ['bogus'],
      ['trace', 'pause'],
      ['goto'],
      ['goto', 'a', 'b'],
      ['version', '--nope'],
    ]) {
      assert.throws(() => parseCommandLine(argv), UsageError, argv.join(' '));
    }
  });
});

describe('runCli', () => {
  it('prints the version document', async () => {
    const { exitCode, documents } = await cli(['version']);

    assert.equal(exitCode, EXIT_CODES.OK);
    assert.deepEqual(documents, [
      { name: 'browser-commander', version: '0.0.0-test', language: 'js' },
    ]);
  });

  it('exits 64 with a JSON usage error', async () => {
    const { exitCode, document, launches } = await cli(['click']);

    assert.equal(exitCode, EXIT_CODES.USAGE);
    assert.equal(document.error.name, 'UsageError');
    assert.equal(launches.length, 0);
    assert.equal((await cli(['cookies', 'import'])).exitCode, 64);
    assert.equal((await cli(['serve'])).exitCode, 64);
    assert.equal((await cli(['goto', 'x', '--engine', 'nope'])).exitCode, 64);
  });

  it('exits 1 with a JSON error when the engine fails', async () => {
    const fakes = createFakeDependencies();
    fakes.dependencies.launchBrowser = async () => {
      throw new Error('Chrome is not installed');
    };

    const { exitCode, document } = await cli(['goto', 'https://a.test'], {
      fakes,
    });

    assert.equal(exitCode, EXIT_CODES.ERROR);
    assert.deepEqual(document, {
      error: { name: 'Error', message: 'Chrome is not installed' },
    });
  });

  it('launches a temporary browser for a page command and closes it', async () => {
    const { exitCode, document, launches, pages } = await cli([
      'eval',
      'document.title',
      '--url',
      'https://a.test/',
      '--browser',
      'chrome',
      // A value starting with "--" needs the --arg=VALUE form.
      '--arg=--lang=de',
      '--headless',
    ]);

    assert.equal(exitCode, 0);
    assert.deepEqual(document, { value: { expression: 'document.title' } });
    assert.deepEqual(launches[0].options, {
      engine: 'playwright',
      headless: true,
      channel: 'chrome',
      args: ['--lang=de'],
    });
    assert.equal(launches[0].closed, true);
    assert.deepEqual(pages[0].calls[0], ['goto', 'https://a.test/']);
  });

  it('attaches with --cdp-endpoint and leaves the browser running', async () => {
    const { exitCode, document, connections, launches } = await cli([
      'goto',
      'https://b.test/',
      '--cdp-endpoint',
      'http://127.0.0.1:9333',
      '--engine',
      'puppeteer',
    ]);

    assert.equal(exitCode, 0);
    assert.deepEqual(document, {
      url: 'https://b.test/',
      title: 'Title of https://b.test/',
    });
    assert.equal(launches.length, 0);
    const [{ options, disconnected, closed }] = connections;
    assert.deepEqual(
      { cdpEndpoint: options.cdpEndpoint, disconnected, closed },
      {
        cdpEndpoint: 'http://127.0.0.1:9333',
        disconnected: true,
        closed: false,
      }
    );
  });

  it('keeps a launched browser open until a signal arrives', async () => {
    const signals = new EventEmitter();
    const documents = [];
    const fakes = createFakeDependencies();
    const running = runCli(['launch', '--keep-open'], {
      stdout: { write: (text) => documents.push(JSON.parse(text)) },
      stdin: new PassThrough(),
      signals,
      dependencies: fakes.dependencies,
    });

    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(documents[0].cdpEndpoint, 'http://127.0.0.1:9222');
    assert.deepEqual(documents[0].args, ['--user-data-dir=/tmp/fake-profile']);
    assert.equal(fakes.launches[0].closed, false);
    signals.emit('SIGTERM');

    assert.equal(await running, 0);
    assert.equal(documents.length, 1);
    assert.equal(fakes.launches[0].closed, true);
  });

  it('closes a launch without --keep-open right after printing', async () => {
    const { exitCode, document, launches } = await cli(['launch']);

    assert.equal(exitCode, 0);
    assert.equal(document.remoteDebuggingPort, 9222);
    assert.equal(launches[0].closed, true);
  });

  it('exits 2 when doctor finds an unlisted difference', async () => {
    const fakes = createFakeDependencies();
    fakes.dependencies.measureParity = async () => ({
      ok: false,
      unlisted: [{ property: 'navigator.webdriver' }],
    });

    const { exitCode, document } = await cli(['doctor'], { fakes });

    assert.equal(exitCode, EXIT_CODES.UNLISTED_DIFFERENCE);
    assert.equal(document.unlisted[0].property, 'navigator.webdriver');
    assert.equal((await cli(['doctor'])).exitCode, 0);
  });

  it('splits profile migrate --include on commas', async () => {
    const { document } = await cli([
      'profile',
      'migrate',
      '--from',
      'chrome',
      '--include',
      'cookies, bookmarks',
      '--domain',
      'a.test',
      '--password-csv',
      '/tmp/export.csv',
      '--include-payment-cards',
    ]);

    // The source browser is grouped under `from` so migrateProfile receives
    // `from.browser` (a flat string here was a bug that threw).
    assert.equal(document.options.from.browser, 'chrome');
    assert.deepEqual(document.options.include, ['cookies', 'bookmarks']);
    assert.deepEqual(document.options.domains, ['a.test']);
    assert.equal(document.options.passwordCsv, '/tmp/export.csv');
    assert.equal(document.options.includePaymentCards, true);
  });

  it('prints migration counts without cookie transfer values', async () => {
    const fakes = createFakeDependencies();
    fakes.dependencies.migrateProfile = async () => ({
      migrated: { cookies: 1, passwords: 2 },
      skipped: [],
      warnings: [],
      cookies: [{ name: 'private-cookie', value: 'private-session-value' }],
    });
    const { exitCode, document } = await cli(
      ['profile', 'migrate', '--from', 'chrome'],
      { fakes }
    );
    assert.equal(exitCode, 0);
    assert.deepEqual(document.migrated, { cookies: 1, passwords: 2 });
    assert.equal('cookies' in document, false);
    assert.doesNotMatch(
      JSON.stringify(document),
      /private-cookie|private-session-value/u
    );
  });

  it('omits migration cookie transfer values from command-script summaries', async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), 'bc-migration-cli-')
    );
    try {
      const script = path.join(directory, 'migration.json');
      await writeFile(
        script,
        JSON.stringify({
          steps: [{ method: 'profile.migrate', params: { from: 'chrome' } }],
        })
      );
      const fakes = createFakeDependencies();
      fakes.dependencies.migrateProfile = async () => ({
        migrated: { cookies: 1 },
        cookies: [{ name: 'private-cookie', value: 'private-session-value' }],
      });
      const { exitCode, document } = await cli(['run', script], { fakes });
      assert.equal(exitCode, 0);
      assert.deepEqual(document.results[0].result.migrated, { cookies: 1 });
      assert.doesNotMatch(
        JSON.stringify(document),
        /private-cookie|private-session-value/u
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('lists cookie sources with per-domain counts', async () => {
    const { exitCode, document } = await cli([
      'cookies',
      'sources',
      '--domain',
      'example.com',
    ]);

    assert.equal(exitCode, 0);
    assert.equal(document.sources[0].browser, 'chrome');
    assert.equal(document.sources[0].cookies, 7);
    assert.deepEqual(document.sources[0].byDomain, { 'example.com': 1 });
  });

  it('lists installed profiles for profile sources', async () => {
    const { exitCode, document } = await cli([
      'profile',
      'sources',
      '--browser',
      'firefox',
    ]);

    assert.equal(exitCode, 0);
    assert.equal(document.profiles[0].browser, 'firefox');
    assert.equal(document.profiles[0].isDefault, true);
  });

  it('prints a profile snapshot report', async () => {
    const { exitCode, document } = await cli([
      'profile',
      'snapshot',
      '--from',
      'edge',
      '--profile',
      'Profile 2',
      '--to',
      'copy',
    ]);

    assert.equal(exitCode, 0);
    assert.equal(document.source.browser, 'edge');
    assert.equal(document.source.profile, 'Profile 2');
    assert.equal(document.target, path.resolve('copy'));
    assert.equal(
      (await cli(['profile', 'snapshot', '--to', 'copy'])).exitCode,
      64
    );
  });

  it('launches a snapshot with --attach snapshot', async () => {
    const fakes = createFakeDependencies();
    const launchBrowser = fakes.dependencies.launchBrowser;
    fakes.dependencies.launchBrowser = async (options) => ({
      ...(await launchBrowser(options)),
      attach: { mode: 'snapshot', snapshot: { target: '/tmp/s' } },
    });

    const { exitCode, document, launches } = await cli(
      ['launch', '--attach', 'snapshot', '--from', 'chrome', '--profile', 'P'],
      { fakes }
    );

    assert.equal(exitCode, 0);
    assert.deepEqual(launches[0].options.attach, {
      mode: 'snapshot',
      browser: 'chrome',
      profile: 'P',
    });
    assert.equal(document.attach.mode, 'snapshot');
    await assertUsageErrors([
      ['launch', '--attach', 'extension'],
      ['launch', '--from', 'chrome'],
      ['launch', '--attach', 'snapshot', '--user-data-dir', '/tmp/x'],
      ['launch', '--attach', 'snapshot', '--launch', 'engine'],
    ]);
  });

  it('attaches through the extension and closes the relay', async () => {
    const { exitCode, document, relays } = await cli([
      'attach',
      '--mode',
      'extension',
      '--port',
      '9444',
      '--timeout',
      '5000',
    ]);

    assert.equal(exitCode, 0);
    assert.deepEqual(Object.keys(document), [
      'mode',
      'extension',
      'tabs',
      'differences',
    ]);
    assert.equal(document.mode, 'extension');
    assert.equal(relays[0].options.port, 9444);
    assert.equal(relays[0].options.timeoutMs, 5000);
    assert.equal(relays[0].closed, true);
    await assertUsageErrors([
      ['attach'],
      ['attach', '--mode', 'snapshot'],
      ['attach', '--mode', 'extension', '--port', 'x'],
    ]);
  });

  it('runs a script and exits 1 when a step failed', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'bc-cli-run-'));
    const script = path.join(dir, 'script.json');
    await writeFile(
      script,
      JSON.stringify({
        steps: [
          { method: 'session.launch' },
          { method: 'page.goto', params: { session: '$session', url: 'x:' } },
          { method: 'nope' },
          { method: 'session.close', params: { session: '$session' } },
        ],
      })
    );
    try {
      const { exitCode, document, launches } = await cli([
        'run',
        script,
        '--headless',
      ]);

      assert.equal(exitCode, 1);
      assert.deepEqual(
        document.results.map((entry) => entry.method),
        ['session.launch', 'page.goto', 'nope', 'session.close']
      );
      assert.deepEqual(document.results[2].error, {
        code: -32601,
        message: 'Unknown method: nope',
      });
      assert.deepEqual(document.results[3].result, { closed: true });
      assert.equal(launches[0].options.headless, true);

      const missing = await cli(['run', path.join(dir, 'missing.json')]);
      assert.equal(missing.exitCode, 1);
      assert.match(missing.document.error.message, /Cannot read/u);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('stops trace start when trace stop writes the marker', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'bc-cli-trace-'));
    try {
      const recording = cli(['trace', 'start', '--out', dir]);
      await new Promise((resolve) => setTimeout(resolve, 50));
      const stop = await cli(['trace', 'stop', '--out', dir]);
      assert.deepEqual(stop.document, { trace: dir, stopRequested: true });
      assert.equal(
        await readFile(path.join(dir, TRACE_STOP_MARKER), 'utf8'),
        ''
      );

      const { exitCode, document } = await recording;
      assert.equal(exitCode, 0);
      assert.deepEqual(document, { trace: dir, stopped: true });

      const view = await cli(['trace', 'view', dir]);
      assert.deepEqual(view.document, {
        viewer: path.join(dir, 'viewer.html'),
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('serves JSON-RPC over the given stdin', async () => {
    const stdin = new PassThrough();
    const documents = [];
    const serving = runCli(['serve', '--stdio'], {
      stdout: { write: (text) => documents.push(JSON.parse(text)) },
      stdin,
      signals: new EventEmitter(),
      dependencies: createFakeDependencies().dependencies,
    });
    stdin.end(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'version' })}\n`
    );

    assert.equal(await serving, 0);
    assert.deepEqual(documents, [
      {
        jsonrpc: '2.0',
        id: 1,
        result: {
          name: 'browser-commander',
          version: '0.0.0-test',
          language: 'js',
        },
      },
    ]);
  });
});

describe('runScript', () => {
  it('rejects scripts without steps', async () => {
    await assert.rejects(runScript({}), /\{"steps": \[\.\.\.\]\}/u);
    await assert.rejects(runScript({ steps: [{}] }), /Step 1 has no/u);
  });
});

describe('Links Notation CLI', () => {
  const directory = useTempTraceDirectory();
  const text = 'Waiting for sign-in';
  const include = ['trace', 'checkpoints'];
  const makePage = () =>
    createFakePage({ snapshot: makeSnapshot({ state: { text } }) });

  it('exports the same bytes as writeTraceLinks for the selected sections and DOM', async () => {
    const bundle = path.join(directory.path, 'run.bc-trace');
    const trace = await startTrace({
      page: makePage(),
      output: bundle,
      links: { output: path.join(bundle, 'trace.lino'), dom: 'text' },
      network: false,
    });
    await trace.stop();

    for (const [options, flags] of [
      [{}, []],
      [
        { include, dom: 'text' },
        ['--include', include.join(','), '--dom', 'text'],
      ],
      [
        { include: ['control-diffs', 'timeline'], dom: 'full' },
        ['--include', 'control-diffs,timeline', '--dom', 'full'],
      ],
    ]) {
      const expected = await writeTraceLinks(
        bundle,
        path.join(directory.path, 'library.lino'),
        options
      );
      const output = path.join(directory.path, 'nested', 'page.lino');
      const { exitCode, document, launches } = await cli([
        'trace',
        'links',
        '--trace',
        bundle,
        '--out',
        output,
        ...flags,
      ]);
      assert.equal(exitCode, EXIT_CODES.OK, JSON.stringify(document));
      assert.deepEqual(document, { path: output });
      assert.equal(launches.length, 0);
      const exported = await readFile(output, 'utf8');
      assert.equal(exported, await readFile(expected, 'utf8'));
      if (options.dom === 'text') {
        assert.match(exported, /^\(dom-text: .*Waiting for sign-in/mu);
        assert.doesNotMatch(exported, /^\((?:timeline|dom-snapshot):/mu);
      }
    }
  });

  it(
    'streams checkpoint text to the requested file before trace stop finalizes it',
    { timeout: 5000 },
    async () => {
      const bundle = path.join(directory.path, 'run.bc-trace');
      const output = path.join(directory.path, 'live', 'page.lino');
      const fakes = createFakeDependencies();
      fakes.dependencies.startTrace = (options) =>
        startTrace({ ...options, page: makePage(), network: false });
      const signals = new EventEmitter();
      const listening = new Promise((resolve) =>
        signals.once('newListener', resolve)
      );
      const recording = cli(
        [
          'trace',
          'start',
          '--out',
          bundle,
          '--links-out',
          output,
          '--links-include',
          include.join(','),
          '--links-dom',
          'text',
        ],
        { fakes, signals }
      );
      try {
        assert.equal(await Promise.race([listening, recording]), 'SIGINT');
        const live = await readFile(output, 'utf8');
        assert.match(live, /^\(dom-text: .*Waiting for sign-in/mu);
        assert.doesNotMatch(live, /^\((?:result|timeline|dom-snapshot):/mu);

        assert.equal(
          (await cli(['trace', 'stop', '--out', bundle])).exitCode,
          EXIT_CODES.OK
        );
        const { exitCode, document } = await recording;
        assert.equal(exitCode, EXIT_CODES.OK);
        assert.deepEqual(document, { trace: bundle, stopped: true });
        assert.match(await readFile(output, 'utf8'), /^\(result:/mu);
      } finally {
        signals.emit('SIGTERM');
        await recording;
      }
    }
  );

  it('captures one text checkpoint after navigation without taking a screenshot', async () => {
    const output = path.join(directory.path, 'page.lino');
    const page = makePage();
    const fakes = createFakeDependencies();
    fakes.dependencies.startTrace = (options) => {
      assert.equal(options.page.url(), 'https://example.com/report');
      return startTrace({ ...options, page });
    };
    const { exitCode, document, launches } = await cli(
      [
        'goto',
        'https://example.com/report',
        '--single-tab',
        '--links-out',
        output,
      ],
      { fakes }
    );
    assert.equal(exitCode, EXIT_CODES.OK, JSON.stringify(document));
    assert.equal(document.url, 'https://example.com/report');
    assert.equal(document.links, output);
    assert.equal(launches[0].closed, true);
    assert.equal(page.state.screenshots, 0);
    const captured = await readFile(output, 'utf8');
    assert.equal(captured.match(/^\(checkpoint:/gmu)?.length, 1);
    assert.match(captured, /^\(dom-text: .*Waiting for sign-in/mu);
    assert.doesNotMatch(captured, /^\((?:timeline|dom-snapshot):/mu);
  });

  it('lists the trace links command and flags in help', async () => {
    for (const args of [[], ['trace']]) {
      const { exitCode, document } = await cli([...args, '--help']);
      assert.equal(exitCode, EXIT_CODES.OK);
      assert.ok(document.commands.includes('trace links'));
    }
    for (const [command, flags] of [
      ['links', ['--trace', '--out', '--include', '--dom']],
      ['start', ['--links-out', '--links-include', '--links-dom']],
    ]) {
      const { exitCode, document } = await cli(['trace', command, '--help']);
      assert.equal(exitCode, EXIT_CODES.OK);
      for (const flag of flags) {
        assert.ok(document.options.includes(flag));
      }
    }
  });

  it('reports invalid link flags as usage errors before opening a browser or bundle', async () => {
    for (const [args, flag] of [
      [['trace', 'links', '--out', 'page.lino'], '--trace'],
      [['trace', 'links', '--trace', 'missing'], '--out'],
      [
        [
          'trace',
          'links',
          '--trace',
          'missing',
          '--out',
          'page.lino',
          '--dom',
          'html',
        ],
        '--dom',
      ],
      [
        ['trace', 'start', '--out', 'missing', '--links-include', 'traces'],
        '--links-include',
      ],
      [
        ['trace', 'start', '--out', 'missing', '--links-dom', 'html'],
        '--links-dom',
      ],
      [['goto', 'https://example.com/', '--links-out='], '--links-out'],
    ]) {
      const { exitCode, document, launches } = await cli(args);
      assert.equal(exitCode, EXIT_CODES.USAGE);
      assert.ok(document.error.message.includes(flag), document.error.message);
      assert.equal(launches.length, 0);
    }
  });
});
