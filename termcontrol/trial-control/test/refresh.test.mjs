import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, appendFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { prepareHistory } from '../prepare-history.mjs';
import { provision } from '../provision.mjs';
import { prepareFreshTrial } from '../refresh.mjs';
import { TRIAL_BOT_ID } from '../switch.mjs';

async function fixture(t) {
  const root = mkdtempSync('/tmp/tcf-');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const parent = join(root, 'p'), botDirectory = join(root, 'old');
  mkdirSync(parent, { mode: 0o700 }); mkdirSync(botDirectory);
  const bot = { id: TRIAL_BOT_ID, name: 'health-coach_dev', helperEvents: {
    first: { state: 'observed', text: 'Exact helper result שלום', at: 1700000000001, identity: { paneId: 'recorded-helper', kind: 'completion', provider: 'codex' } },
    delivered: { state: 'delivered', text: 'Already delivered', at: 1700000000002 },
  } };
  writeFileSync(join(botDirectory, 'bot.json'), JSON.stringify(bot));
  writeFileSync(join(botDirectory, 'chat.jsonl'), JSON.stringify({ id: 'old', role: 'operator', text: 'Old original', at: 1700000000000 }) + '\n');
  const ledgerFile = join(root, 'ledger.jsonl'), ownerWordsFile = join(root, 'owner-words.jsonl');
  writeFileSync(ledgerFile, ''); writeFileSync(ownerWordsFile, '');
  const original = await prepareHistory({ parent, botDirectory, ledgerFile, ownerWordsFile });
  await provision({ directory: original.directory, cwd: root, helpers: 2 });
  return { root, directory: original.directory, botDirectory, ledgerFile, ownerWordsFile };
}

test('Start prepares fresh verified history, exact attributed observed results and retained previous record', async t => {
  const f = await fixture(t);
  const runtimeFile = join(f.directory, 'runtime.json');
  const runtime = JSON.parse(readFileSync(runtimeFile));
  runtime.env = { TC_CLAUDE_BIN: '/nonexistent/fake-only', TC_CODEX_BIN: '/nonexistent/fake-only' };
  writeFileSync(runtimeFile, JSON.stringify(runtime));
  const previous = readFileSync(join(f.directory, 'record.sqlite'));
  appendFileSync(join(f.botDirectory, 'chat.jsonl'), JSON.stringify({ id: 'new', role: 'operator', text: 'Changed since preparation', at: 1700000000003 }) + '\n');
  const before = readFileSync(join(f.botDirectory, 'bot.json'));
  const updates = [];
  const fresh = await prepareFreshTrial({ ...f, progress: value => updates.push(value) });
  assert.notEqual(fresh.directory, f.directory);
  assert.deepEqual(readFileSync(join(f.directory, 'record.sqlite')), previous);
  assert.deepEqual(readFileSync(join(f.botDirectory, 'bot.json')), before);
  const manifest = JSON.parse(readFileSync(join(fresh.directory, 'manifest.json')));
  assert.ok(manifest.entries.some(entry => entry.envelope.payload.text === 'Changed since preparation'));
  const helper = manifest.entries.find(entry => entry.envelope.payload.legacy.locator === 'bot.json:/helperEvents/first');
  assert.equal(helper.envelope.payload.text, 'Exact helper result שלום');
  assert.equal(manifest.sources.find(source => source.id === helper.envelope.source).sender, 'recorded-helper');
  assert.deepEqual(fresh.moved, [{ key: 'first', itemId: helper.id }]);
  assert.ok(updates.some(value => value.phase === 'copying' && value.completed > 0 && value.completed === value.total));
  const config = JSON.parse(readFileSync(join(fresh.directory, 'runtime.json')));
  assert.equal(config.cwd, f.root); assert.equal(config.helpers, 2);
  assert.deepEqual(config.env, runtime.env);
  assert.equal(config.historySnapshot, manifest.snapshot);
  assert.equal(JSON.parse(readFileSync(join(fresh.directory, 'verification.json'))).restartVerified, true);
});

test('a source change during import refuses with old and prior record untouched', async t => {
  const f = await fixture(t);
  const before = readFileSync(join(f.botDirectory, 'bot.json'));
  let changed = false;
  await assert.rejects(prepareFreshTrial({ ...f, progress(value) {
    if (!changed && value.phase === 'copying' && value.completed > 0) {
      changed = true;
      appendFileSync(join(f.botDirectory, 'chat.jsonl'), JSON.stringify({ id: 'racing', role: 'operator', text: 'Changed during copy', at: 1700000000004 }) + '\n');
    }
  } }), /changed while copying/i);
  assert.equal(changed, true);
  assert.deepEqual(readFileSync(join(f.botDirectory, 'bot.json')), before);
  assert.equal(existsSync(join(f.directory, 'record.sqlite')), true);
});
