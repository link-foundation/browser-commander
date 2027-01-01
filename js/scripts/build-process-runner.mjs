// A fresh npm consumer cannot inherit our Peggy override. Ship only the
// self-contained ProcessRunner entry point for applications without the peer.
import { isBuiltin } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { metafile } = await build({
  entryPoints: [
    fileURLToPath(import.meta.resolve('command-stream/process-runner')),
  ],
  outfile: 'dist/process-runner.mjs',
  bundle: true,
  format: 'esm',
  platform: 'node',
  packages: 'external',
  metafile: true,
  banner: { js: '// command-stream/process-runner (Unlicense)' },
});

// Keep third-party code visible to the lockfile and consumer audits.
for (const output of Object.values(metafile.outputs)) {
  for (const { path } of output.imports) {
    if (!isBuiltin(path)) {
      throw new Error(`Unexpected ProcessRunner dependency: ${path}`);
    }
  }
}
