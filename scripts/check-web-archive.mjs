#!/usr/bin/env node

/**
 * Decide whether the links lychee rejected are really broken.
 *
 * `links.yml` runs lychee with `fail: false` and lets this script decide, so
 * everything that separates "the documentation needs editing" from "a third
 * party had a bad minute" lives here. Ways that decision used to go wrong:
 *
 *   1. The report was scraped with a bullet-line regular expression that had no
 *      idea which section it was in, so
 *      `https://docs.github.com/actions/security-guides/using-secrets-in-github-actions`
 *      - listed under `## Redirects per input` as a healthy 302 - was reported
 *      as a broken link with no archived copy, and failed the job.
 *   2. `[502] https://github.com/microsoft/playwright/issues/35743` was treated
 *      like a 404. A 5xx is the server saying the problem is on its side; the
 *      same URL answered 200 on the next run. Failing a pull request for it is
 *      a false positive, and the Wayback Machine cannot rescue it either -
 *      a live page that nobody has archived has no snapshot to fall back to.
 *   3. `[503]` from chromium.googlesource.com, followed by a re-check that
 *      timed out, was reported as confirmed broken. A timeout after a 5xx is
 *      the same host still not answering; the links answered 200 elsewhere.
 *   4. A README linked `blob/main/docs/chrome-for-testing.md`, a doc the same
 *      pull request adds (run 39651456194). READMEs are published to npm, PyPI
 *      and crates.io, so they link docs on main by absolute URL, and main has
 *      the file only once the pull request merges. A 404 on this
 *      repository's main branch is checked against the checkout instead.
 *   5. One re-check seconds after lychee gave up is not patient enough: run
 *      48168869041 failed main for a chromium.googlesource.com 503 that
 *      recovered within minutes (issue #218). Transient answers are now
 *      retried with a doubling wait within a shared budget.
 *
 * So: only the errors section is read, every rejected URL is re-checked from
 * this script, and a refusal to answer is retried before it is believed.
 * Confirmed failures without an archive and incomplete verification both fail
 * the gate, with different diagnostics so maintainers can act on them.
 *
 * Usage:
 *   node scripts/check-web-archive.mjs
 *
 * Environment variables:
 *   - LYCHEE_OUTPUT: path to lychee's markdown output (default: lychee/out.md)
 *   - GITHUB_REPOSITORY: `owner/repo` whose main-branch links are checked
 *     against the checkout (set by GitHub Actions)
 *   - CI_SCRIPTS_DEBUG=1: trace parsing and every verdict (default: off)
 *
 * GitHub Actions outputs:
 *   - all_archived: 'true' when nothing needs a human
 *
 * Exit codes:
 *   - 0: every rejected link is recovered, archived or present in this checkout
 *   - 1: at least one link is gone or could not be verified
 */

import { readFileSync, appendFileSync, existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { debug } from './debug-print.mjs';

const WAYBACK_API = 'https://archive.org/wayback/available?url=';
const REQUEST_TIMEOUT_MS = 10000;

// A host that answers 5xx or 429 - or nothing at all - has not said the link
// is gone, and one re-check seconds after lychee gave up is not patient
// enough: run 48168869041 failed main for a chromium.googlesource.com 503
// that recovered within minutes (issue #218). Transient answers are retried
// with a doubling wait, up to RECHECK_ROUNDS attempts per URL, and the waits
// share a budget across all rejected URLs so a mass outage cannot run the job
// into its timeout-minutes backstop.
const RECHECK_ROUNDS = 6;
const RECHECK_INITIAL_WAIT_MS = 5000;
const RECHECK_BUDGET_MS = 240000;

const sleep = (ms) =>
  new Promise((resolve) => globalThis.setTimeout(resolve, ms));

/**
 * Write output to the GitHub Actions output file.
 * @param {string} name - Output name
 * @param {string} value - Output value
 */
function setOutput(name, value) {
  const outputFile = process.env.GITHUB_OUTPUT;
  if (outputFile) {
    appendFileSync(outputFile, `${name}=${value}\n`);
  }
  console.log(`${name}=${value}`);
}

/**
 * Extract the rejected links from lychee's markdown report.
 *
 * The report is a sequence of `## ` sections; only `## Errors per input` lists
 * failures. `## Redirects per input` and `## Summary` describe links that are
 * fine, and reading a URL out of them is how a 302 became a build failure.
 *
 * A failure line looks like:
 *   * [502] <https://example.com/x> (at 94:99) | Rejected status code: 502
 *
 * @param {string} content - lychee's markdown output
 * @returns {{url: string, status: string}[]} one entry per unique URL
 */
export function extractRejectedLinks(content) {
  const links = [];
  const seen = new Set();
  let inErrors = false;

  for (const line of content.split(/\r?\n/)) {
    // `### Errors in <file>` stays inside the section; only `## ` ends it.
    if (/^##(?!#)\s/.test(line)) {
      inErrors = /^##\s+Errors\b/i.test(line);
      debug('section', { line: line.trim(), inErrors });
      continue;
    }
    if (!inErrors) {
      continue;
    }

    const match = line.match(
      /^\s*[*-]\s+\[([^\]]+)\]\s+<?(https?:\/\/[^\s>)]+)>?/
    );
    if (!match) {
      continue;
    }

    const status = match[1].trim();
    const url = match[2].replace(/[.,;!?]+$/, '');
    if (seen.has(url)) {
      continue;
    }
    seen.add(url);
    links.push({ url, status });
  }

  debug('rejected links parsed', links);
  return links;
}

/**
 * Classify a lychee status token.
 *
 * `transient` means the check said nothing about the link: the server refused
 * to answer this time (429, any 5xx). `gone` means it answered that the
 * resource is not there. `unknown` covers the network-level failures, which
 * look the same whether a domain died or a runner blinked - those go through
 * the archive check rather than being waved through.
 *
 * @param {string} status - the token inside the brackets, e.g. `502`, `ERROR`
 * @returns {'gone' | 'transient' | 'unknown'}
 */
export function classifyStatus(status) {
  const code = Number.parseInt(status, 10);
  if (Number.isNaN(code)) {
    return 'unknown';
  }
  if (code === 429 || code >= 500) {
    return 'transient';
  }
  if (code >= 400) {
    return 'gone';
  }
  return 'transient';
}

/**
 * Whether a re-check answer says nothing about the link: no answer at all
 * (a timeout), a rate limit, or any 5xx. The server is still refusing to
 * answer, so the link has not been shown to be gone.
 *
 * @param {number | null} status - the re-check status, null when no answer
 * @returns {boolean}
 */
export function isTransientStatus(status) {
  return status === null || status === 429 || status >= 500;
}

/**
 * Ask the URL itself, once, before believing the report.
 *
 * Redirects are followed: lychee rejects on the final status, and so does this.
 *
 * @param {string} url - the URL to re-check
 * @param {typeof fetch} [fetchImpl] - injection point for tests
 * @returns {Promise<{alive: boolean, status: number | null}>}
 */
export async function recheck(url, fetchImpl = fetch) {
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS
  );

  try {
    const response = await fetchImpl(url, {
      redirect: 'follow',
      signal: controller.signal,
    });
    debug('recheck', { url, status: response.status });
    return { alive: response.status < 400, status: response.status };
  } catch (error) {
    debug('recheck failed', { url, error: error.message });
    return { alive: false, status: null };
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}

/**
 * Check whether a URL has an archived version in the Wayback Machine.
 * https://archive.org/help/wayback_api.php
 * @param {string} url - The URL to check
 * @param {typeof fetch} [fetchImpl] - injection point for tests
 * @returns {Promise<{available: boolean, archiveUrl: string|null, timestamp: string|null}>}
 */
export async function checkWaybackMachine(url, fetchImpl = fetch) {
  const apiUrl = `${WAYBACK_API}${encodeURIComponent(url)}`;

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS
  );

  try {
    const response = await fetchImpl(apiUrl, {
      headers: {
        'User-Agent': 'broken-link-checker/1.0 (GitHub Actions CI)',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      console.warn(`  Wayback API returned ${response.status} for ${url}`);
      return { available: false, archiveUrl: null, timestamp: null };
    }

    const data = await response.json();

    if (data.archived_snapshots?.closest?.available === true) {
      const snapshot = data.archived_snapshots.closest;
      const archiveUrl = snapshot.url.replace(/^http:\/\//, 'https://');
      return {
        available: true,
        archiveUrl,
        timestamp: snapshot.timestamp,
      };
    }

    return { available: false, archiveUrl: null, timestamp: null };
  } catch (error) {
    console.warn(
      `  Failed to check Wayback Machine for ${url}: ${error.message}`
    );
    return { available: false, archiveUrl: null, timestamp: null };
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}

/**
 * Format a Wayback timestamp (YYYYMMDDHHmmss) as a readable date.
 * @param {string} timestamp - e.g. "20231015143022"
 * @returns {string} - e.g. "2023-10-15"
 */
export function formatTimestamp(timestamp) {
  if (!timestamp || timestamp.length < 8) {
    return timestamp;
  }
  return `${timestamp.slice(0, 4)}-${timestamp.slice(4, 6)}-${timestamp.slice(6, 8)}`;
}

/**
 * The checkout path a link to this repository's main branch names.
 *
 * @param {string} url - a rejected link
 * @param {string | undefined} repository - `owner/repo`
 * @returns {string | null} the path relative to the checkout root, or null
 */
export function ownRepositoryPath(url, repository) {
  if (!repository) {
    return null;
  }
  const repo = `https://github.com/${repository}/`.toLowerCase();
  if (!url.toLowerCase().startsWith(repo)) {
    return null;
  }
  const match = url.slice(repo.length).match(/^(?:blob|tree)\/main\/([^?#]+)/);
  const relative = match?.[1];
  return relative ? decodeURIComponent(relative) : null;
}

/**
 * Decide the fate of one rejected link.
 *
 * A transient answer is not final: the re-check is repeated up to
 * `maxRounds` times with a doubling wait, because a host that recovers a
 * minute after lychee gave up is still a working link (issue #218). A
 * definitive answer - 2xx or any 4xx other than 429 - ends the loop at once.
 *
 * @param {{url: string, status: string}} link - as parsed from the report
 * @param {{recheckImpl?: Function, waybackImpl?: Function, repository?: string, fileExists?: Function, waitImpl?: Function, maxRounds?: number, initialWaitMs?: number}} [deps]
 * @returns {Promise<{url: string, status: string, verdict: 'alive' | 'transient' | 'unmerged' | 'archived' | 'gone', rounds?: number, archiveUrl?: string, date?: string}>}
 */
export async function judge(link, deps = {}) {
  const recheckImpl = deps.recheckImpl ?? recheck;
  const waybackImpl = deps.waybackImpl ?? checkWaybackMachine;
  const repository = deps.repository ?? process.env.GITHUB_REPOSITORY;
  const fileExists =
    deps.fileExists ?? ((relative) => existsSync(path.resolve(relative)));
  const waitImpl = deps.waitImpl ?? sleep;
  const maxRounds = deps.maxRounds ?? RECHECK_ROUNDS;
  let waitMs = deps.initialWaitMs ?? RECHECK_INITIAL_WAIT_MS;

  // A file the checkout has is on main as soon as this branch merges.
  const own = link.status === '404' && ownRepositoryPath(link.url, repository);
  if (own && fileExists(own)) {
    debug('linked file is in the checkout', { url: link.url, path: own });
    return { ...link, verdict: 'unmerged' };
  }

  let second = await recheckImpl(link.url);
  let rounds = 1;
  while (rounds < maxRounds && isTransientStatus(second.status)) {
    await waitImpl(waitMs);
    waitMs *= 2;
    second = await recheckImpl(link.url);
    rounds += 1;
    debug('recheck round', { url: link.url, rounds, status: second.status });
  }

  if (second.alive) {
    return { ...link, verdict: 'alive', rounds };
  }

  // After a 429 or 5xx, every round refused or went unanswered: the host is
  // still not answering, and a host that answered resolves.
  if (isTransientStatus(second.status)) {
    return { ...link, verdict: 'transient', rounds };
  }

  const archive = await waybackImpl(link.url);
  if (archive.available) {
    return {
      ...link,
      verdict: 'archived',
      archiveUrl: archive.archiveUrl,
      date: formatTimestamp(archive.timestamp),
    };
  }
  return { ...link, verdict: 'gone' };
}

/* c8 ignore start -- exercised end to end by the links workflow */
async function main() {
  const lycheeOutput = process.env.LYCHEE_OUTPUT || 'lychee/out.md';

  console.log('=== Broken link verdicts ===\n');
  console.log(`Reading lychee output from: ${lycheeOutput}\n`);

  if (!existsSync(lycheeOutput)) {
    throw new Error(
      'Missing lychee report after a failed link check; verification is incomplete.'
    );
  }

  const rejected = extractRejectedLinks(readFileSync(lycheeOutput, 'utf-8'));

  if (rejected.length === 0) {
    throw new Error(
      'Failed lychee check has no parseable rejected URLs; verification is incomplete.'
    );
  }

  console.log(`Found ${rejected.length} rejected URL(s). Re-checking...\n`);

  // The waits share one budget across all rejected URLs, so a mass outage
  // spends at most RECHECK_BUDGET_MS of patience before the remaining URLs
  // are judged on a single re-check. The job's timeout-minutes stays the
  // backstop.
  let waitedMs = 0;
  const verdicts = [];
  for (const link of rejected) {
    console.log(`Checking: [${link.status}] ${link.url}`);
    const budgetLeft = waitedMs < RECHECK_BUDGET_MS;
    const verdict = await judge(link, {
      waitImpl: (ms) => {
        waitedMs += ms;
        return sleep(ms);
      },
      maxRounds: budgetLeft ? RECHECK_ROUNDS : 1,
    });
    verdicts.push(verdict);
    console.log(`  -> ${verdict.verdict}`);
    // Small delay to avoid rate-limiting the Wayback API.
    await sleep(500);
  }

  for (const { url, status, rounds } of verdicts.filter(
    (v) => v.verdict === 'alive'
  )) {
    console.log(
      `::notice title=Link recovered on re-check::${url} was reported as [${status}] ` +
        `by lychee but answered normally on re-check${rounds > 1 ? ` after ${rounds} rounds` : ''}. ` +
        `Nothing to fix here; the first check hit a transient failure.`
    );
  }

  for (const { url, status, rounds } of verdicts.filter(
    (v) => v.verdict === 'transient'
  )) {
    console.log(
      `::error title=Link verification incomplete::${url} was reported as [${status}] ` +
        `and could not be verified after ${rounds ?? 1} re-check${(rounds ?? 1) > 1 ? 's' : ''} ` +
        `with a doubling wait. This run cannot say whether the link is valid. ` +
        `Retry the workflow after the host recovers.`
    );
  }

  for (const { url } of verdicts.filter((v) => v.verdict === 'unmerged')) {
    console.log(
      `::notice title=Link to a file this branch adds::${url} is not on main ` +
        `yet, but the checkout has the file, so it resolves once this merges.`
    );
  }

  const archived = verdicts.filter((v) => v.verdict === 'archived');
  for (const { url, archiveUrl, date } of archived) {
    console.log(
      `::notice title=Broken link - Web Archive available (${date})::` +
        `Broken link detected: ${url}\n` +
        `A Web Archive snapshot from ${date} is available.\n` +
        `Suggested fix: replace the broken link with the archived version:\n` +
        `  ${archiveUrl}`
    );
  }

  const gone = verdicts.filter((v) => v.verdict === 'gone');
  for (const { url, status } of gone) {
    console.log(
      `::error title=Broken link - No Web Archive fallback::` +
        `Broken link detected: ${url} (lychee reported [${status}], confirmed on re-check)\n` +
        `No archived version was found in the Wayback Machine.\n` +
        `How to fix:\n` +
        `  1. Find an updated URL for the same or equivalent content and replace the link.\n` +
        `  2. Remove the link if the content is no longer relevant.\n` +
        `  3. Add the URL to .lycheeignore if it is a known false positive (e.g. localhost, example.com).`
    );
  }

  console.log('\n=== Summary ===\n');
  for (const { url, verdict } of verdicts) {
    console.log(`  ${verdict.padEnd(9)} ${url}`);
  }

  const incomplete = verdicts.some((v) => v.verdict === 'transient');
  setOutput(
    'all_archived',
    gone.length === 0 && !incomplete ? 'true' : 'false'
  );

  if (gone.length > 0 || incomplete) {
    console.log(
      '\nAction required: resolve confirmed broken links or retry incomplete checks.'
    );
    process.exit(1);
  }
  process.exit(0);
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error('Unexpected error:', error);
    process.exit(1);
  });
}
/* c8 ignore stop */
