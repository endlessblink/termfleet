import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveProviderCommand, readProvidersConfig } from '../scripts/lib/provider-config.mjs';
import { chooseHelperModel } from '../scripts/lib/helper-model-choice.mjs';
import { brainBrief } from '../termcontrol/bridge/bot-run.mjs';

test('resolveProviderCommand reads custom agy command from providers.json and falls back to agy', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-prov-cfg-'));
  const cfgPath = path.join(dir, 'providers.json');
  try {
    assert.equal(resolveProviderCommand('agy', { config: readProvidersConfig({ env: { TERMFLEET_PROVIDERS_CONFIG: cfgPath } }) }).command, 'agy');

    fs.writeFileSync(cfgPath, JSON.stringify({ agy: { command: '/home/user/.local/bin/agy-api 1' } }));
    const resolved = resolveProviderCommand('agy', { config: readProvidersConfig({ env: { TERMFLEET_PROVIDERS_CONFIG: cfgPath } }) });
    assert.equal(resolved.command, '/home/user/.local/bin/agy-api 1');
    assert.equal(resolved.bin, '/home/user/.local/bin/agy-api');
    assert.deepEqual(resolved.args, ['1']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('chooseHelperModel validates agy models and efforts', () => {
  const picked = chooseHelperModel('agy', { model: 'gemini-2.5-pro', effort: 'high' }, { required: true });
  assert.deepEqual(picked, { model: 'gemini-2.5-pro', effort: 'high' });

  const defaults = chooseHelperModel('agy', {}, { required: false });
  assert.deepEqual(defaults, { model: 'gemini-2.5-pro', effort: 'medium' });

  assert.throws(() => chooseHelperModel('agy', { model: 'gemini-2.5-pro', effort: 'bogus' }, { required: true }), /AGY effort/);
  assert.throws(() => chooseHelperModel('agy', {}, { required: true }), /require explicit --model and --effort/);
});

test('workspaceTabHelpers builds AGY startup command with TC_CONFIG_DIR and MASTER_PLAN_HOME', () => {
  const src = fs.readFileSync(path.resolve('src/stores/workspaceTabHelpers.ts'), 'utf8');
  assert.match(src, /TC_CONFIG_DIR="/);
  assert.match(src, /MASTER_PLAN_HOME="/);
  assert.match(src, /--model/);
  assert.match(src, /--effort/);
  assert.match(src, /-i \$\{quoteFn\(task\)\}/);
});

test('bot-run.mjs standing instructions document --provider <codex|claude|agy>', () => {
  const brief = brainBrief({ name: 'desk', job: 'helper', rules: '' });
  assert.ok(brief.includes('--provider <codex|claude|agy>'));
});
