import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, cpSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { Bots } from '../../bridge/bots.mjs';
import { Routines } from '../../bridge/routines.mjs';
import { prepareHistory } from '../prepare-history.mjs';
import { provision } from '../provision.mjs';
import { createTrialIntegration } from '../integration.mjs';
import { TRIAL_BOT_ID as id } from '../switch.mjs';

// Read-only source defaults verified against the loaded gateway's environment:
// no TC_CONFIG_DIR override. Every operation below targets the /tmp copy.
const sourceBot = process.env.TC_D83_SOURCE_BOT || join(homedir(), '.config/termcontrol/bots', id);
const sourceLedger = process.env.TC_D83_SOURCE_LEDGER || join(homedir(), '.local/share/termfleet/requirements/ledger.jsonl');
const sourceWords = process.env.TC_D83_SOURCE_WORDS || join(homedir(), '.config/termcontrol/owner-words.jsonl');
const available = process.env.TC_D83_COPY_LIVE === '1' && existsSync(join(sourceBot, 'bot.json')) && existsSync(sourceLedger);
const hash = value => createHash('sha256').update(value).digest('hex');
function files(directory, prefix = '') {
  return Object.fromEntries(readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const relative = join(prefix, entry.name), full = join(directory, entry.name);
    return entry.isDirectory() ? Object.entries(files(full, relative)) : [[relative, hash(readFileSync(full))]];
  }).sort(([a], [b]) => a.localeCompare(b)));
}

test('D83 private live-file copy: fresh Start, visible stuck results, open-helper refusal, atomic rollback and reversible repeat', { skip: !available }, async t => {
  const root = mkdtempSync('/tmp/tcs-');
  let integration;
  t.after(async () => { await integration?.close(); rmSync(root, { recursive: true, force: true }); });
  const bots = new Bots({ dir: join(root, 'bots'), panesNow: async () => [],
    run: async () => { throw Error('Providers must never run in the copied-history test'); },
    bins: { claude: '/nonexistent/copy-no-ai', codex: '/nonexistent/copy-no-ai' } });
  cpSync(sourceBot, bots.folder(id), { recursive: true });
  mkdirSync(bots.reqDir(), { recursive: true });
  const ledgerFile = join(bots.reqDir(), 'ledger.jsonl'), ownerWordsFile = join(root, 'owner-words.jsonl');
  cpSync(sourceLedger, ledgerFile);
  if (existsSync(sourceWords)) cpSync(sourceWords, ownerWordsFile); else writeFileSync(ownerWordsFile, '');
  const original = bots.read(id);
  const observed = Object.entries(original.helperEvents || {}).filter(([, event]) => event.state === 'observed');
  assert.equal(original.id, id); assert.equal(original.name, 'health-coach_dev');
  assert.ok(observed.length > 0, 'The copied live source must contain stuck observed results');
  t.diagnostic(`Copied observed helper results: ${observed.length}; no source text printed.`);
  const routines = new Routines({ file: join(root, 'routines.json') });
  routines.create({ pane: `bot:${id}`, text: 'Private copied-history routine', days: [1], time: '09:15' });
  const savedRoutines = structuredClone(routines.forPane(`bot:${id}`));
  const parent = join(root, 'p'); mkdirSync(parent, { mode: 0o700 });
  const prepared = await prepareHistory({ parent, botDirectory: bots.folder(id), ledgerFile, ownerWordsFile });
  await provision({ directory: prepared.directory, cwd: root, helpers: 2 });
  let helpersClosed = true;
  integration = createTrialIntegration({ directory: prepared.directory, bots, routines, ownerWordsFile, helperClosed: () => helpersClosed });

  // A fresh old-chat row after initial preparation must be included by Start.
  bots.append(id, { role: 'operator', text: 'Private D83 change after initial preparation.' });
  const helperFile = join(bots.folder(id), 'helpers.json');
  const savedHelpers = existsSync(helperFile) ? readFileSync(helperFile) : null;
  const enrolled = savedHelpers ? JSON.parse(savedHelpers) : [];
  writeFileSync(helperFile, JSON.stringify([...enrolled, { paneId: 'private-open-helper', name: 'Private open helper', followed: false }]));
  helpersClosed = false;
  const refusedFiles = files(bots.folder(id));
  const readiness = await integration.control.readiness();
  assert.equal(readiness.canStart, false);
  assert.ok(readiness.reasons.some(reason => reason.includes('Private open helper')));
  await assert.rejects(integration.control.command('on'), /idle old ownership/);
  assert.deepEqual(files(bots.folder(id)), refusedFiles);
  assert.equal(integration.runtime.child, null);
  if (savedHelpers) writeFileSync(helperFile, savedHelpers); else rmSync(helperFile);
  helpersClosed = true;
  const unchangedReadiness = await integration.control.readiness();
  assert.equal(unchangedReadiness.canStart, false);
  assert.ok(unchangedReadiness.reasons.some(reason => reason.includes('previous handoff is still waiting to return')));
  await assert.rejects(integration.control.command('on'), /idle old ownership/);
  // The real source additionally holds an unrelated, unbound return grant. It
  // must keep refusing. Only this private fixture settles that separate work so
  // the requested observed-result migration can be exercised without weakening
  // the production gate or changing anything in the live bot.
  const privateBot = bots.read(id);
  assert.equal(privateBot.ownerTaskReturn?.helperReturn?.state, 'granted');
  assert.equal(privateBot.ownerTaskReturn.helperReturn.eventId, undefined);
  privateBot.ownerTaskReturn.helperReturn = { ...privateBot.ownerTaskReturn.helperReturn, state: 'cancelled', reason: 'Synthetic private fixture settlement; live grant unchanged' };
  bots.write(privateBot);
  t.diagnostic('Unmodified copy refused its unrelated unbound grant; only the private fixture cancelled that grant before success checks.');
  const cleanReadiness = await integration.control.readiness();
  assert.equal(cleanReadiness.canStart, true, cleanReadiness.reasons.join(' '));

  // Inject a failure after archive side effects; the entire old folder and its
  // routine settings must return exactly, including still-observed results.
  const beforeFailure = files(bots.folder(id));
  const archive = integration.control.adapter.archiveOld;
  integration.control.adapter.archiveOld = async () => { await archive(); throw Error('Private mid-transfer failure'); };
  await assert.rejects(integration.control.command('on'), /Private mid-transfer failure/);
  assert.equal(integration.control.read().mode, 'off');
  assert.deepEqual(files(bots.folder(id)), beforeFailure);
  assert.deepEqual(routines.forPane(`bot:${id}`), savedRoutines);
  assert.equal(integration.runtime.runner, null);
  integration.control.adapter.archiveOld = archive;

  assert.equal((await integration.control.command('on')).enabled, true);
  const activeDirectory = integration.control.read().recordDirectory;
  assert.notEqual(activeDirectory, prepared.directory);
  const view = await integration.runtime.runner.view();
  assert.ok(view.entries.some(entry => entry.payload.text === 'Private D83 change after initial preparation.'));
  const imported = view.entries.filter(entry => entry.payload.legacy?.store === 'helpers' && entry.payload.legacy.original.state === 'observed');
  assert.equal(imported.length, observed.length);
  const archivedBot = JSON.parse(readFileSync(join(bots.dir, 'archived', id, 'bot.json')));
  for (const [key, event] of observed) {
    const item = imported.find(entry => entry.payload.legacy.locator === `bot.json:/helperEvents/${key}`);
    assert.ok(item);
    assert.equal(item.payload.text, event.text);
    assert.equal(item.sender, event.role ?? event.actor ?? event.by ?? event.identity?.paneId ?? 'legacy-unknown');
    assert.equal(archivedBot.helperEvents[key].state, 'moved');
    assert.equal(archivedBot.helperEvents[key].moved.itemId, item.id);
    assert.equal(archivedBot.helperEvents[key].moved.reason, 'moved to the new chat');
  }
  const restore = integration.control.adapter.restoreSettings;
  let restoreFailures = 0;
  integration.control.adapter.restoreSettings = async saved => {
    const result = await restore(saved);
    if (restoreFailures++ === 0) throw Error('Private Back interruption after restoring');
    return result;
  };
  await assert.rejects(integration.control.command('off'), /Private Back interruption/);
  assert.equal(integration.control.read().mode, 'error');
  const interruptedReturn = JSON.parse(readFileSync(join(bots.folder(id), 'bot.json')));
  for (const [key] of observed) assert.equal(interruptedReturn.helperEvents[key].state, 'moved');
  assert.equal((await integration.control.command('off')).mode, 'off');
  integration.control.adapter.restoreSettings = restore;
  const returned = bots.read(id);
  for (const [key] of observed) assert.equal(returned.helperEvents[key].state, 'moved');
  assert.deepEqual(routines.forPane(`bot:${id}`), savedRoutines);
  assert.equal((await integration.control.command('on')).enabled, true);
  assert.equal(existsSync(join(activeDirectory, 'record.sqlite')), true, 'Previous trial record remains retained');
  assert.equal((await integration.control.command('off')).mode, 'off');
});
