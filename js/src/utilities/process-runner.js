import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// Share an application's command-stream instance. Only an absent optional
// peer should select the bundled runner. Surface errors inside installed peers.
function runnerPath() {
  try {
    return require.resolve('command-stream/process-runner');
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') {
      throw error;
    }
    return '../../dist/process-runner.mjs';
  }
}

export const { ProcessRunner } = require(runnerPath());
