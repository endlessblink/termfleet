#!/usr/bin/env node
// Baseline/candidate native launch diagnosis. Private sockets/data, inert provider only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';

const binary = process.argv[2];
const expectRefused = process.argv[3] === '--expect-refused';
if (!binary || !path.isAbsolute(binary)) throw Error('Pass the absolute native binary path to test.');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-managed-probe-'));
const runtime = path.join(root, 'runtime'), data = path.join(root, 'data'), bin = path.join(root, 'bin');
for (const dir of [runtime, data, bin]) fs.mkdirSync(dir, { mode: 0o700 });
const receipt = path.join(root, 'provider.json');
fs.writeFileSync(path.join(bin, 'codex'), `#!${process.execPath}\nimport fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(receipt)}, JSON.stringify({argv:process.argv.slice(2),pid:process.pid}));\nconsole.log('INERT_PROVIDER_STARTED');\nsetInterval(()=>{},1000);\n`, { mode: 0o700 });
const socket = path.join(runtime, 'terminal-workspace', 'daemon.sock');
const request = (message) => new Promise((resolve, reject) => {
  const client = net.createConnection(socket); let bytes = ''; let settled = false;
  const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); client.destroy(); error ? reject(error) : resolve(value); };
  const timer = setTimeout(() => finish(Error('private daemon response timed out')), 5000);
  client.on('connect', () => client.end(JSON.stringify(message) + '\n'));
  client.on('data', chunk => { bytes += chunk; });
  client.on('end', () => { try { finish(null, JSON.parse(bytes)); } catch (error) { finish(error); } });
  client.on('error', error => finish(error));
});
const log = fs.openSync(path.join(root, 'daemon.log'), 'w', 0o600);
const daemon = spawn(binary, ['--terminal-workspace-daemon'], {
  cwd: root,
  env: { PATH: bin + path.delimiter + '/usr/bin:/bin', LANG: 'C.UTF-8', XDG_RUNTIME_DIR: runtime, XDG_DATA_HOME: data },
  stdio: ['ignore', log, log],
});
const exited = once(daemon, 'exit');
const proof = { binary: fs.realpathSync(binary), sha256: createHash('sha256').update(fs.readFileSync(binary)).digest('hex'), root, modelCalls: 0 };
try {
  for (let attempt = 0; attempt < 100; attempt++) {
    try { proof.status = await request({ type: 'status' }); break; } catch {
      if (daemon.exitCode !== null) throw Error('Private daemon exited before readiness');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
  assert.equal(proof.status?.pid, daemon.pid, 'must be our private daemon');
  const id = 'synthetic-managed-agent';
  proof.launch = await request({ type: 'ensureManagedAgentSession', id, cwd: root, cols: 80, rows: 24,
    launch: { version: 1, provider: 'codex', model: 'gpt-5.3-codex', effort: 'high', task: 'INERT_TASK' } });
  if (proof.launch.type === 'ensureSession') {
    for (let n = 0; n < 100 && !fs.existsSync(receipt); n++) await new Promise(resolve => setTimeout(resolve, 20));
    assert.ok(fs.existsSync(receipt), 'native creation must actually start the inert provider');
    proof.provider = JSON.parse(fs.readFileSync(receipt, 'utf8'));
    assert.deepEqual(proof.provider.argv, ['-m', 'gpt-5.3-codex', '-c', 'model_reasoning_effort=high', 'INERT_TASK']);
    proof.duplicate = await request({ type: 'ensureManagedAgentSession', id, cwd: root, cols: 80, rows: 24,
      launch: { version: 1, provider: 'codex', model: 'gpt-5.3-codex', effort: 'high', task: 'INERT_TASK' } });
    assert.equal(proof.duplicate.reused, true, 'same request must reuse its live agent');
    assert.equal(JSON.parse(fs.readFileSync(receipt, 'utf8')).pid, proof.provider.pid);
    await request({ type: 'killSession', id });
    proof.compatible = true;
  } else {
    assert.equal(fs.existsSync(receipt), false, 'refused launch must not spawn');
    proof.compatible = false;
  }
  proof.remaining = (await request({ type: 'listSessions' })).sessions?.length;
  assert.equal(proof.remaining, 0);
  assert.equal(proof.compatible, !expectRefused, 'native launch must match the declared baseline/candidate expectation');
  if (expectRefused) assert.match(proof.launch.message, /unknown field `effort`/, 'baseline must fail for the reported cause');
} catch (error) {
  proof.error = String(error.stack || error); process.exitCode = 1;
} finally {
  if (proof.launch?.type === 'ensureSession' && proof.remaining !== 0 && daemon.exitCode === null) {
    try { await request({ type: 'killSession', id: 'synthetic-managed-agent' }); } catch { /* owned daemon shutdown below */ }
  }
  if (daemon.exitCode === null && daemon.signalCode === null) daemon.kill('SIGTERM');
  await exited;
  fs.closeSync(log);
  proof.daemonExited = daemon.exitCode !== null || daemon.signalCode !== null;
  fs.writeFileSync(path.join(root, 'proof.json'), JSON.stringify(proof, null, 2) + '\n');
  console.log(JSON.stringify(proof, null, 2));
}
