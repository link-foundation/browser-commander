// On POSIX, run from the repository root after installing the JS lock:
// node --experimental-import-meta-resolve experiments/issue-216/command-stream-managed-exit.mjs
import { once } from 'node:events';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const jsManifest = pathToFileURL(resolve('js/package.json'));
const { ProcessRunner } = await import(
  import.meta.resolve('command-stream/process-runner', jsManifest)
);

const runner = new ProcessRunner(
  {
    mode: 'exec',
    file: process.execPath,
    args: [
      '-e',
      "process.on('SIGTERM', () => setTimeout(() => process.exit(0), 250)); console.log('ready'); setTimeout(() => {}, 1500);",
    ],
  },
  { mirror: false, capture: false, killGrace: 1000 }
);
runner.start();
const child = runner.child;
await once(child.stdout, 'data');
runner.kill('SIGTERM');
console.log(
  'runner result and child exit code:',
  (await runner).code,
  child.exitCode
);
for (let attempt = 0; attempt < 30 && child.exitCode === null; attempt++) {
  await delay(50);
}
console.log('eventual child exit code:', child.exitCode);
