import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { configuredCodexChoice, codexCatalogue, chooseHelperModel, confirmModelChoice, modelChoicesForPanes } from './lib/helper-model-choice.mjs';
import { recordStarter, settleStarter, readStarters } from './lib/helper-starter.mjs';

const models = [
  { model: 'fixture-small', effort: 'low', efforts: ['low', 'high'] },
  { model: 'fixture-large', effort: 'high', efforts: ['medium', 'high'] },
];
const catalogue = () => ({ models, configured: {} });
const claude = () => ({ status: 0, stdout: '--effort <level>   Effort level\n       (low, medium, high, xhigh, max)\n  --next option' });

test('agent choices are explicit for both providers; unsupported effort does not fall back', () => {
  for (const provider of ['codex', 'claude']) {
    assert.throws(() => chooseHelperModel(provider, {}, { required: true }), /explicit --model and --effort/);
    assert.throws(() => chooseHelperModel(provider, { model: 'fixture-small' }, { required: true }), /explicit/);
  }
  assert.deepEqual(chooseHelperModel('codex', { model: 'fixture-small', effort: 'high' }, { catalogue }), { model: 'fixture-small', effort: 'high' });
  assert.throws(() => chooseHelperModel('codex', { model: 'fixture-small', effort: 'medium' }, { catalogue }), /Available efforts: low, high/);
  assert.throws(() => chooseHelperModel('codex', { model: 'invented', effort: 'low' }, { catalogue }), /Available models: fixture-small, fixture-large/);
  assert.throws(() => chooseHelperModel('shell', { effort: 'high' }), /not supported/);
  assert.throws(() => chooseHelperModel('codex', { model: true }, { catalogue }), /needs a value/);
  assert.throws(() => chooseHelperModel('codex', { effort: true }, { catalogue }), /needs a value/);
});

test('plain human defaults use Codex configuration or catalogue, and Claude has one documented default', () => {
  assert.deepEqual(chooseHelperModel('codex', {}, { catalogue }), { model: 'fixture-small', effort: 'low' });
  assert.deepEqual(chooseHelperModel('codex', {}, { catalogue: () => ({ models, configured: { model: 'fixture-large', effort: 'medium' } }) }), { model: 'fixture-large', effort: 'medium' });
  assert.deepEqual(chooseHelperModel('claude', {}, { run: claude }), { model: 'sonnet', effort: 'medium' });
  assert.deepEqual(chooseHelperModel('claude', { model: 'opus', effort: 'xhigh' }, { run: claude }), { model: 'opus', effort: 'xhigh' });
  assert.throws(() => chooseHelperModel('claude', { effort: 'ultra' }, { run: claude }), /Installed choices: low, medium, high, xhigh, max/);
});

test('only root scalar model settings are read; scoped profiles do not replace them', () => {
  assert.deepEqual(configuredCodexChoice('model = "chosen" # comment\nmodel_reasoning_effort = \'high\'\n[profiles.other]\nmodel="different"'), { model: 'chosen', effort: 'high' });
});

test('catalogue comes from the installed version; exact configured pair can extend it', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-model-catalogue-'));
  const root = path.join(home, '.codex'); fs.mkdirSync(root);
  const run = () => ({ status: 0, stdout: 'codex-cli fixture-version' });
  const cache = { client_version: 'fixture-version', fetched_at: new Date().toISOString(), models: [{ slug: 'from-installed', visibility: 'list', priority: 2, default_reasoning_level: 'low', supported_reasoning_levels: [{ effort: 'low' }] }, { slug: 'hidden', visibility: 'hide' }] };
  try {
    fs.writeFileSync(path.join(root, 'models_cache.json'), JSON.stringify(cache));
    assert.deepEqual(codexCatalogue({ home, env: {}, run }).models.map(m => m.model), ['from-installed']);
    cache.client_version = 'old-version'; fs.writeFileSync(path.join(root, 'models_cache.json'), JSON.stringify(cache));
    assert.equal(codexCatalogue({ home, env: {}, run }).models[0].model, 'from-installed', 'a still-running older CLI can refresh the same account catalogue');
    cache.fetched_at = '2020-01-01T00:00:00Z'; fs.writeFileSync(path.join(root, 'models_cache.json'), JSON.stringify(cache));
    assert.throws(() => codexCatalogue({ home, env: {}, run }), /stale/);
    fs.writeFileSync(path.join(root, 'config.toml'), 'model="configured-custom"\nmodel_reasoning_effort="high"\n');
    assert.deepEqual(codexCatalogue({ home, env: {}, run }).models[0].efforts, ['high']);
    fs.writeFileSync(path.join(root, 'models_cache.json'), '{broken');
    assert.throws(() => codexCatalogue({ home, env: {}, run }), /unreadable/);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('native rejection and missing or altered choice echo fail plainly, never silently succeed', () => {
  const request = { model: 'fixture-small', effort: 'low' };
  const reply = { ok: true, childPaneId: 'terminal-model-fixture' };
  assert.match(confirmModelChoice(request, reply).reason, /did not confirm.*no default-model retry/);
  assert.equal(confirmModelChoice(request, { ...reply, model: 'fixture-small', effort: 'high' }).ok, false);
  assert.equal(confirmModelChoice(request, { ...reply, ...request }).ok, true);
  const refused = { ok: false, reason: 'Native model field is unsupported' };
  assert.deepEqual(confirmModelChoice(request, refused), refused);
});

test('starter retains requested choices and ownership even when native echo is missing; list distinguishes confirmation', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-model-starter-'));
  try {
    const request = { requestId: 'fixture-model', cwd: directory, provider: 'codex', createdAt: 1, model: 'fixture-small', effort: 'high' };
    recordStarter(request, { kind: 'unverified' }, { directory });
    settleStarter(request.requestId, { requestId: request.requestId, ok: true, childPaneId: 'terminal-fixture' }, { directory });
    const rows = readStarters({ directory });
    assert.equal(rows[0].state, 'started');
    assert.equal(rows[0].modelChoiceConfirmed, false);
    const [pane] = modelChoicesForPanes([{ id: 'terminal-fixture', provider: 'codex' }], rows);
    assert.equal(pane.model, request.model); assert.equal(pane.effort, request.effort);
    assert.equal(pane.modelChoiceConfirmed, false);
    assert.equal(modelChoicesForPanes([{ id: 'terminal-other', provider: 'codex' }], rows)[0].model, null);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
