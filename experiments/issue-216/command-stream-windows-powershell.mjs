import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import {
  runCommand,
  runWindowsPowerShell,
} from '../../js/src/utilities/subprocess.js';

assert.equal(process.platform, 'win32', 'Run on Windows');

const profile = path.resolve('active Windows test profile');
const child = spawn(
  process.execPath,
  ['-e', 'setTimeout(() => {}, 15000)', '--', `--user-data-dir=${profile}`],
  { stdio: 'ignore' }
);
const closed = once(child, 'close');
try {
  await once(child, 'spawn');
  const script = `Get-CimInstance Win32_Process -Filter 'ProcessId = ${child.pid}' | Select-Object -ExpandProperty CommandLine`;
  const args = ['-NoProfile', '-NonInteractive', '-Command', script];
  async function nativeOutput(detached) {
    const probe = spawn('powershell.exe', args, {
      detached,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let stdout = '';
    probe.stdout.setEncoding('utf8');
    probe.stdout.on('data', (text) => {
      stdout += text;
    });
    const [code] = await once(probe, 'close');
    return { stdout, code };
  }
  const results = {
    attached: await nativeOutput(false),
    detached: await nativeOutput(true),
    commandStream: await runCommand('powershell.exe', args),
    attachedPowerShell: await runWindowsPowerShell(script),
  };
  const includesProfile = (stdout) =>
    stdout.toLowerCase().includes(profile.toLowerCase());
  for (const [mode, { code, stdout }] of Object.entries(results)) {
    process.stdout.write(
      `${mode} code=${code} length=${stdout.length} profile=${includesProfile(stdout)}\n`
    );
  }
  assert.ok(includesProfile(results.attached.stdout));
  assert.ok(includesProfile(results.attachedPowerShell.stdout));
} finally {
  child.kill();
  await closed;
}
