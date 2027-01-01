#!/usr/bin/env node

/**
 * Publish to npm using OIDC trusted publishing
 * Usage: node scripts/publish-to-npm.mjs [--should-pull]
 *   should_pull: Optional flag to pull latest changes before publishing (for release job)
 *
 * Uses link-foundation libraries:
 * - use-m: Dynamic package loading without package.json dependencies
 * - command-stream: Modern shell command execution with streaming support
 * - lino-arguments: Unified configuration from CLI args, env vars, and .lenv files
 */

import { readFileSync, appendFileSync } from 'fs';

import {
  isVersionPublished,
  permanentPublishFailure,
  stagedPublish,
} from './npm-registry.mjs';

import {
  commandErrorText,
  loadCommandStream,
  loadLinoArguments,
} from '../../scripts/use-module.mjs';

const PACKAGE_NAME = 'browser-commander';
const [{ $ }, { makeConfig }] = await Promise.all([
  loadCommandStream(),
  loadLinoArguments(),
]);

// Parse CLI arguments using lino-arguments
const config = makeConfig({
  yargs: ({ yargs, getenv }) =>
    yargs.option('should-pull', {
      type: 'boolean',
      default: getenv('SHOULD_PULL', false),
      describe: 'Pull latest changes before publishing',
    }),
});

const { shouldPull } = config;
const MAX_RETRIES = 3;
const RETRY_DELAY = 10000; // 10 seconds

/**
 * Sleep for specified milliseconds
 * @param {number} ms
 */
function sleep(ms) {
  return new Promise((resolve) => globalThis.setTimeout(resolve, ms));
}

/**
 * Append to GitHub Actions output file
 * @param {string} key
 * @param {string} value
 */
function setOutput(key, value) {
  const outputFile = process.env.GITHUB_OUTPUT;
  if (outputFile) {
    appendFileSync(outputFile, `${key}=${value}\n`);
  }
}

async function main() {
  try {
    if (shouldPull) {
      // Pull the latest changes we just pushed
      await $`git pull origin main`;
    }

    // Get current version
    const packageJson = JSON.parse(readFileSync('./package.json', 'utf8'));
    const currentVersion = packageJson.version;
    console.log(`Current version to publish: ${currentVersion}`);

    // Check if this version is already published on npm
    console.log(
      `Checking if version ${currentVersion} is already published...`
    );
    const versionIsPublished = await isVersionPublished(
      PACKAGE_NAME,
      currentVersion
    );

    if (versionIsPublished) {
      console.log(`Version ${currentVersion} is already published to npm`);
      setOutput('published', 'true');
      setOutput('published_version', currentVersion);
      setOutput('already_published', 'true');
      return;
    }

    console.log(
      `Version ${currentVersion} not found on npm, proceeding with publish...`
    );

    // Publish to npm using OIDC trusted publishing with retry logic
    for (let i = 1; i <= MAX_RETRIES; i++) {
      console.log(`Publish attempt ${i} of ${MAX_RETRIES}...`);
      try {
        await $`npm run changeset:publish`;
        setOutput('published', 'true');
        setOutput('published_version', currentVersion);
        console.log(
          `\u2705 Published ${PACKAGE_NAME}@${currentVersion} to npm`
        );
        return;
      } catch (error) {
        const output = commandErrorText(error);
        if (stagedPublish(output)) {
          console.log(
            'Upload already staged. Waiting for public download in the verification step.'
          );
          setOutput('staged', 'true');
          setOutput('published_version', currentVersion);
          return;
        }
        if (permanentPublishFailure(output)) {
          throw new Error(
            'npm refused publication. Check trusted publishing permissions and the tarball size before retrying.',
            { cause: error }
          );
        }
        if (i < MAX_RETRIES) {
          console.log(
            `Publish failed: ${error.message}, waiting ${RETRY_DELAY / 1000}s before retry...`
          );
          await sleep(RETRY_DELAY);
        }
      }
    }

    console.error(`\u274C Failed to publish after ${MAX_RETRIES} attempts`);
    process.exit(1);
  } catch (error) {
    console.error('Error:', error.message);
    process.exit(1);
  }
}

main();
