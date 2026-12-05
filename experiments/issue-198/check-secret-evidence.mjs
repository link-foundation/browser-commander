// Run with npm exec --package=secretlint@14.1.0 -- node this-file.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'secret-evidence-'));
const token = `ghp_${'a'.repeat(36)}`;
const run = (command, args) =>
  spawnSync(command, args, { cwd: dir, encoding: 'utf8' });
try {
  execFileSync('git', ['init', '-q'], { cwd: dir });
  copyFileSync(
    join(root, '.secretlintrc.json'),
    join(dir, '.secretlintrc.json')
  );
  writeFileSync(join(dir, '.gitignore'), '*.log\n*.gz\n');
  writeFileSync(join(dir, 'clean.js'), 'export const clean = true;\n');
  writeFileSync(join(dir, 'evidence.log'), token);
  execFileSync('git', ['add', '-f', '.'], { cwd: dir });
  const old = run('secretlint', ['--secretlintignore', '.gitignore', '**/*']);
  assert.equal(
    old.status,
    0,
    'old glob should reproduce the ignored-evidence gap'
  );
  const scan = () =>
    run(process.execPath, [join(root, 'scripts/check-secrets.mjs')]);
  const plain = scan();
  assert.equal(plain.status, 1, plain.stderr);
  assert.match(plain.stdout + plain.stderr, /GitHub/);
  console.log(
    'Tracked ignored plaintext: baseline passed; corrected scan rejects synthetic credential.'
  );
  writeFileSync(join(dir, 'evidence.log'), 'clean');
  writeFileSync(join(dir, 'compressed.log.gz'), gzipSync(token));
  execFileSync('git', ['add', '-f', '.'], { cwd: dir });
  const compressed = scan();
  assert.equal(compressed.status, 1, compressed.stderr);
  assert.match(compressed.stdout + compressed.stderr, /GitHub/);
  console.log(
    'Compressed evidence: corrected scan rejects synthetic credential.'
  );
  writeFileSync(join(dir, 'compressed.log.gz'), gzipSync('clean'));
  assert.equal(scan().status, 0);
  console.log('Clean evidence: corrected scan passes.');
  // The frozen C++ template log includes JSON output from its scanner test.
  // This exact impossible key is reproducible from that template's source.
  const fixture = (body) =>
    JSON.stringify({
      sourceContent: `-----BEGIN ${'PRIVATE KEY'}-----\nMI${body}\n-----END ${'PRIVATE KEY'}-----\n`,
    });
  writeFileSync(join(dir, 'evidence.log'), fixture('a'.repeat(118)));
  assert.equal(scan().status, 0, 'known synthetic template fixture must pass');
  writeFileSync(join(dir, 'evidence.log'), 'clean');
  writeFileSync(
    join(dir, 'compressed.log.gz'),
    gzipSync(fixture(`${'a'.repeat(117)}b`))
  );
  const differentKey = scan();
  assert.equal(differentKey.status, 1, differentKey.stderr);
  assert.match(differentKey.stdout + differentKey.stderr, /PrivateKey/);
  console.log(
    'Only the exact synthetic fixture is allowed; a one-byte different private-key pattern in compressed evidence is rejected.'
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
