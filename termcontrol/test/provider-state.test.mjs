import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createProviderState } from '../bridge/provider-state.mjs';
import { Bots, parseBrainLine } from '../bridge/bots.mjs';
const parseBrainLineForTest = () => parseBrainLine('claude', JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1', model: 'claude-sonnet-5-5' }));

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

test('a bot\'s provider fields live only in provider-state.json after its next write; reads still see them', () => {
  const dir = tmp(); const bots = new Bots({ dir, run: async () => ({ text: 'x' }) });
  const { bot } = bots.create({ name: 'Coach T', provider: 'codex', cwd: os.tmpdir() });
  const saved = bots.read(bot.id); saved.active = 'codex'; saved.fallback = 'claude'; saved.model = 'gpt-6.1-sol'; bots.write(saved);
  const onDisk = JSON.parse(fs.readFileSync(path.join(bots.folder(bot.id), 'bot.json'), 'utf8'));
  for (const key of ['provider', 'active', 'fallback', 'model', 'sessions']) assert.equal(key in onDisk, false, `${key} is not in bot.json`);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'provider-state.json'), 'utf8')).bots[bot.id].model, 'gpt-6.1-sol');
  const again = new Bots({ dir, run: async () => ({ text: 'x' }) }).read(bot.id);
  assert.equal(again.provider, 'codex'); assert.equal(again.fallback, 'claude'); assert.equal(again.model, 'gpt-6.1-sol');
  assert.equal(bots.archived().length, 0);
});
test('a bot written before this change still reads correctly and is moved on its first write', () => {
  const dir = tmp(); const bots = new Bots({ dir, run: async () => ({ text: 'x' }) });
  const { bot } = bots.create({ name: 'Old Bot', provider: 'claude', cwd: os.tmpdir() });
  const file = path.join(bots.folder(bot.id), 'bot.json');
  const legacy = { ...JSON.parse(fs.readFileSync(file, 'utf8')), provider: 'claude', active: 'codex', fallback: 'codex' };
  fs.writeFileSync(file, JSON.stringify(legacy));
  fs.rmSync(path.join(dir, 'provider-state.json'), { force: true });
  const fresh = new Bots({ dir, run: async () => ({ text: 'x' }) });
  assert.equal(fresh.read(bot.id).active, 'codex');
  fresh.write(fresh.read(bot.id));
  assert.equal('active' in JSON.parse(fs.readFileSync(file, 'utf8')), false);
  assert.equal(fresh.read(bot.id).active, 'codex');
});

test('the model pill source: a run reports its model; GPT falls back to its configured model; never an empty "Default"', () => {
  const dir = tmp(); const home = tmp(); fs.mkdirSync(path.join(home, '.codex')); fs.writeFileSync(path.join(home, '.codex', 'config.toml'), 'model = "gpt-6.1-sol"\n');
  const bots = new Bots({ dir, run: async () => ({ text: 'x' }) }); bots.codexHome = home;
  const { bot } = bots.create({ name: 'Pill T', provider: 'codex', cwd: os.tmpdir() });
  assert.equal(bots.summary(bot.id).liveModel.id, 'gpt-6.1-sol');
  bots.providerState.setLive(bot.id, { provider: 'codex', model: 'gpt-6.1-sol-high', at: 1 });
  assert.deepEqual(bots.summary(bot.id).liveModel, { id: 'gpt-6.1-sol-high', source: 'run' });
  const c = bots.create({ name: 'Pill C', provider: 'claude', cwd: os.tmpdir() }).bot;
  assert.equal(bots.summary(c.id).liveModel, null, 'unknown until its first run: the page says starting, not Default');
  assert.deepEqual(parseBrainLineForTest(), { session: 's1', model: 'claude-sonnet-5-5' });
});

test('effort: low, medium or high reaches each provider\'s own command; anything else is refused; empty means the default', async () => {
  const { effortArgs } = await import('../bridge/bots.mjs');
  assert.deepEqual(effortArgs('claude', { effort: 'high' }), ['--effort', 'high']);
  assert.deepEqual(effortArgs('codex', { effort: 'low' }), ['-c', 'model_reasoning_effort="low"']);
  assert.deepEqual(effortArgs('claude', {}), []); assert.deepEqual(effortArgs('codex', { effort: 'max;rm' }), []);
  const dir = tmp(); const bots = new Bots({ dir, run: async () => ({ text: 'x' }) });
  const { bot } = bots.create({ name: 'Effort T', provider: 'claude', cwd: os.tmpdir() });
  assert.equal(bots.update(bot.id, { id: bot.id, effort: 'high' }).ok, true);
  assert.equal(bots.summary(bot.id).effort, 'high');
  assert.ok(bots.update(bot.id, { id: bot.id, effort: 'ultra' }).error);
  assert.equal(bots.update(bot.id, { id: bot.id, effort: '' }).ok, true);
  assert.equal(bots.summary(bot.id).effort, null);
});
