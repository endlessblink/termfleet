import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createProviderState } from '../bridge/provider-state.mjs';
import { Bots } from '../bridge/bots.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tc-pstate-'));

test('limits, usage and alerts share one file; the newest usage reading wins', () => {
  const dir = tmp(); const s = createProviderState({ file: path.join(dir, 'provider-state.json') });
  s.setLimit('claude', { limitedUntil: 5, text: 'x' });
  s.setUsage('claude', { observedAt: 200, rate_limits: { five_hour: { used_percentage: 10 } } });
  s.setUsage('claude', { observedAt: 100, rate_limits: { five_hour: { used_percentage: 99 } } });
  s.setAlerts({ k: true });
  const all = JSON.parse(fs.readFileSync(path.join(dir, 'provider-state.json'), 'utf8'));
  assert.equal(all.limits.claude.limitedUntil, 5); assert.equal(all.usage.claude.rate_limits.five_hour.used_percentage, 10); assert.deepEqual(all.alerts, { k: true });
});
test('an old provider-health.json is imported once, so no limit is lost in the move', () => {
  const dir = tmp(); fs.writeFileSync(path.join(dir, 'provider-health.json'), JSON.stringify({ codex: { limitedUntil: 9 } }));
  assert.equal(createProviderState({ file: path.join(dir, 'provider-state.json') }).limits().codex.limitedUntil, 9);
});
test('Bots reads and writes limits only through the provider state', () => {
  const dir = tmp(); const bots = new Bots({ dir, run: async () => ({ text: 'x' }) });
  bots.markLimited('claude', { text: 'launch guard refused', resetsAt: null });
  assert.equal(bots.health().claude.kind, 'launch-guard');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'provider-state.json'), 'utf8')).limits.claude.kind, 'launch-guard');
  assert.equal(fs.existsSync(path.join(dir, 'provider-health.json')), false, 'the old file is not written any more');
});

test('writers in several processes never lose each other\'s changes', async () => {
  const dir = tmp(); const file = path.join(dir, 'provider-state.json');
  const { spawn } = await import('node:child_process');
  const run = (key) => new Promise((resolve) => spawn(process.execPath, ['--input-type=module', '-e', `import { createProviderState } from ${JSON.stringify(path.resolve('termcontrol/bridge/provider-state.mjs'))}; const s = createProviderState({ file: ${JSON.stringify(file)} }); for (let i = 0; i < 15; i++) s.setLimit(${JSON.stringify(key)} + i, { n: i });`], { stdio: 'ignore' }).on('exit', resolve));
  await Promise.all([run('a'), run('b'), run('c')]);
  assert.equal(Object.keys(createProviderState({ file }).limits()).length, 45);
});
