import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { provision } from '../provision.mjs';
import { TRIAL_BOT_ID } from '../switch.mjs';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'trial-provision-'));
  const owner = { id: randomUUID(), conversation: randomUUID(), role: 'owner', sender: 'owner', run: randomUUID(), token: randomUUID() };
  const before = { sources: [owner] };
  const manifest = { botId: TRIAL_BOT_ID, owner, snapshot: 'a'.repeat(64) };
  writeFileSync(join(directory, 'manifest.json'), JSON.stringify(manifest));
  writeFileSync(join(directory, 'config.json'), JSON.stringify(before));
  writeFileSync(join(directory, 'record.sqlite'), 'not a real database: runtime must verify history before use');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return { directory, cwd: directory, before, manifest };
}
test('private provisioning preserves imported identity, allocates fresh run capabilities and leaves everything off', async t => {
  const f = fixture(t), result = await provision({ ...f, helpers: 2 });
  assert.equal(result.enabled, false);
  const after = JSON.parse(readFileSync(join(f.directory, 'config.json')));
  assert.deepEqual(after.sources[0], f.before.sources[0]); assert.equal(after.sources.length, 4);
  assert.equal(new Set(after.sources.map(source => source.run)).size, 4);
  assert.equal(new Set(after.sources.map(source => source.token)).size, 4);
  assert.equal(statSync(join(f.directory, 'runtime.json')).mode & 0o777, 0o600);
  assert.equal(existsSync(join(f.directory, 'core.sock')), false);
  assert.equal(existsSync(join(f.directory, 'switch.json')), false);
  await assert.rejects(provision({ ...f, helpers: 2 }), /fresh imported record/);
});
test('provision refuses a writer holding the kernel lock even before it has a socket', async t => {
  const f = fixture(t);
  const holder = spawn('flock', ['-n', join(f.directory, 'writer.lock'), process.execPath, '-e', 'process.stdout.write("locked\\n");process.stdin.resume();'], { stdio: ['pipe', 'pipe', 'pipe'] });
  holder.stderr.resume(); await once(holder.stdout, 'data');
  try { await assert.rejects(provision(f), /Stop the private core/); assert.equal(existsSync(join(f.directory, 'runtime.json')), false); }
  finally { const exit = once(holder, 'exit'); holder.stdin.end(); await exit; }
});
test('interrupted source provisioning resumes exact preallocated capabilities without rebinding', async t => {
  const f = fixture(t);
  const after = { sources: [...f.before.sources, { ...f.before.sources[0], id: randomUUID(), run: randomUUID(), token: randomUUID(), sender: 'bot', role: 'bot' }, { ...f.before.sources[0], id: randomUUID(), run: randomUUID(), token: randomUUID(), sender: 'helper', role: 'agent' }] };
  const transaction = { before: f.before, after, runtime: { version: 1, bot: TRIAL_BOT_ID, cwd: f.cwd, provider: 'claude', model: 'sonnet', helpers: 1, historySnapshot: f.manifest.snapshot } };
  writeFileSync(join(f.directory, 'provision-pending.json'), JSON.stringify(transaction));
  writeFileSync(join(f.directory, 'config.json'), JSON.stringify(after));
  await provision({ ...f, helpers: 1 });
  assert.deepEqual(JSON.parse(readFileSync(join(f.directory, 'config.json'))), after);
  assert.deepEqual(JSON.parse(readFileSync(join(f.directory, 'runtime.json'))), transaction.runtime);
  assert.equal(existsSync(join(f.directory, 'provision-pending.json')), false);
});
