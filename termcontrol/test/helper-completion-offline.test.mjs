import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { Bots } from '../bridge/bots.mjs';
import { createHelperCompletionObserver } from '../bridge/helper-completion-observer.mjs';
import { completionLifecycle } from '../bridge/adapters/codex.mjs';
import { readOfflineCodexCompletion } from '../bridge/offline-helper-completion.mjs';
import { readOwnerFollowCompletion } from '../bridge/owner-follow-completion.mjs';
import { PATHS } from '../bridge/paths.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-exact-offline-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'private-session.jsonl');
  const sessionId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  fs.writeFileSync(file, JSON.stringify({ type: 'session_meta', payload: { id: sessionId } }) + '\n');
  const checkpoint = completionLifecycle({ sessionId }, null, file);
  const helper = { paneId: 'worker', provider: 'codex', sessionId, cwd: dir, at: 100,
    completionEnrollment: { source: checkpoint.source, cursor: checkpoint.cursor } };
  let helpers = [helper], inventory = { daemon: true, panes: [] }, bots;
  const forbidden = [];
  const open = () => {
    bots = new Bots({ dir: path.join(dir, 'bots'), fill: () => null });
    for (const method of ['wake', 'drain', 'reconcileHelperEvents', 'endFollow']) bots[method] = () => { forbidden.push(method); throw Error(`Forbidden ${method}`); };
  };
  open();
  const { bot } = bots.create({ name: 'Private observation parent', cwd: dir });
  bots.append(bot.id, { id: 'private-owner', role: 'operator', text: 'Check this exact helper result.' });
  const observe = (overrides = {}) => createHelperCompletionObserver({
    automatic: { draining: false, observe: fn => fn() }, bots,
    currentPanes: async () => { if (inventory instanceof Error) throw inventory; return inventory; },
    readHelpers: () => helpers,
    readLifecycle: (pane, enrolled) => completionLifecycle(pane, enrolled, file),
    // Every source is an owned synthetic fixture; never resolve a real session.
    readOfflineLifecycle: (pane, enrolled) => readOfflineCodexCompletion(pane, enrolled, { file }),
    ...overrides,
  })();
  const complete = () => fs.appendFileSync(file, ['task_started', 'task_complete'].map(type => JSON.stringify({
    timestamp: '2026-11-04T20:00:00Z', type: 'event_msg', payload: { type, turn_id: 'private-turn', last_agent_message: 'Exact private result.' },
  })).join('\n') + '\n');
  return { helper, file, bot, complete, observe, restart: open, forbidden,
    events: () => Object.values(bots.read(bot.id).helperEvents || {}),
    setInventory: value => { inventory = value; }, setHelpers: value => { helpers = value; },
    get bots() { return bots; } };
}

for (const mode of ['absent', 'exited', 'unknown-provider', 'unavailable', 'inventory-error']) test(`exact enrolled result survives ${mode} without dispatch or retirement`, async t => {
  const f = fixture(t);
  if (mode === 'exited') f.setInventory({ daemon: true, panes: [{ id: f.helper.paneId, provider: 'codex', sessionId: f.helper.sessionId, alive: false, exited: true }] });
  if (mode === 'unknown-provider') f.setInventory({ daemon: true, panes: [{ id: f.helper.paneId, provider: 'codex', sessionId: f.helper.sessionId,
    alive: null, turn: 'unknown', providerPresence: { state: 'unknown', reason: 'Private daemon root identity is unavailable.' } }] });
  if (mode === 'unavailable') f.setInventory({ daemon: false, panes: [] });
  if (mode === 'inventory-error') f.setInventory(Error('Private inventory is unavailable.'));
  const options=mode==='unknown-provider' ? {readLifecycle:()=>{throw Error('Unknown provider must use the exact persisted-source reader.');}} : {};
  f.complete();
  await f.observe(options);
  assert.equal(f.events().length, 1, 'persist the exact terminal result despite missing live inventory');
  assert.equal(f.events()[0].state, 'observed');
  assert.equal(f.events()[0].identity.sessionId, f.helper.sessionId);
  assert.match(f.events()[0].text, /Exact private result/);
  assert.equal(f.bots.queues.get(f.bot.id), undefined);
  assert.equal(f.bots.read(f.bot.id).queued, undefined);
  f.restart(); await f.observe(options);
  assert.equal(f.events().length, 1, 'restart cannot duplicate the source result');
  assert.deepEqual(f.forbidden, [], 'receipt observation has no execution or retirement capability');
});

for (const mode of ['session-conflict', 'provider-conflict', 'duplicate-pane', 'missing-session', 'missing-provider', 'missing-cwd', 'missing-checkpoint', 'duplicate-original']) test(`offline observation refuses ${mode}`, async t => {
  const f = fixture(t); f.complete();
  const pane = { id: f.helper.paneId, provider: 'codex', sessionId: f.helper.sessionId, alive: false };
  if (mode === 'session-conflict') f.setInventory({ daemon: false, panes: [{ ...pane, sessionId: 'foreign-session' }] });
  if (mode === 'provider-conflict') f.setInventory({ daemon: false, panes: [{ ...pane, provider: 'claude' }] });
  if (mode === 'duplicate-pane') f.setInventory({ daemon: true, panes: [pane, { ...pane }] });
  if (mode === 'missing-session') delete f.helper.sessionId;
  if (mode === 'missing-provider') delete f.helper.provider;
  if (mode === 'missing-cwd') {
    delete f.helper.cwd;
    f.setInventory({ daemon: true, panes: [{ ...pane, alive: null, cwd: '/must-not-substitute-for-recorded-enrollment' }] });
  }
  if (mode === 'missing-checkpoint') delete f.helper.completionEnrollment;
  if (mode === 'duplicate-original') f.setHelpers([f.helper, { ...f.helper }]);
  await f.observe(); assert.equal(f.events().length, 0);
  if (mode === 'missing-checkpoint') {
    const key = JSON.stringify([f.helper.paneId, String(f.helper.at), 'codex', f.helper.sessionId]);
    assert.match(f.bots.read(f.bot.id).helperEnrollments[key].unresolved, /lacks an exact persisted source checkpoint/);
  }
});

for (const mode of ['wrong-header', 'replaced-source', 'truncated-source', 'partial-record', 'malformed-record', 'mid-record-checkpoint', 'symlink']) test(`exact offline reader refuses ${mode}`, async t => {
  const f = fixture(t); f.complete();
  if (mode === 'wrong-header') {
    const bytes = fs.readFileSync(f.file, 'utf8');
    fs.writeFileSync(f.file, bytes.replace(f.helper.sessionId, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'));
  }
  if (mode === 'replaced-source') {
    fs.renameSync(f.file, `${f.file}.prior`);
    fs.copyFileSync(`${f.file}.prior`, f.file);
  }
  if (mode === 'truncated-source') fs.truncateSync(f.file, 1);
  if (mode === 'partial-record') fs.appendFileSync(f.file, '{"type":');
  if (mode === 'malformed-record') fs.appendFileSync(f.file, 'not-json\n');
  if (mode === 'mid-record-checkpoint') f.helper.completionEnrollment.cursor--;
  if (mode === 'symlink') {
    fs.renameSync(f.file, `${f.file}.target`);
    fs.symlinkSync(`${f.file}.target`, f.file);
  }
  await f.observe();
  assert.equal(f.events().length, 0);
  const key = JSON.stringify([f.helper.paneId, String(f.helper.at), 'codex', f.helper.sessionId]);
  assert.equal(f.bots.read(f.bot.id).helperEnrollments[key].retryable, true);
  assert.ok(f.bots.read(f.bot.id).helperEnrollments[key].unresolved);
  assert.deepEqual(f.forbidden, []);
});

test('missing unique source cannot fall back to another session', t => {
  const f = fixture(t); f.complete();
  const result = readOfflineCodexCompletion({ provider: 'codex', sessionId: f.helper.sessionId }, f.helper.completionEnrollment, { file: null });
  assert.match(result.unresolved, /unique session source/);
});

test('Stop preserves historical source receipt without permitting dispatch or retirement', async t => {
  const f = fixture(t), bot = f.bots.read(f.bot.id);
  bot.helperStop = { at: f.helper.at + 1 }; f.bots.writeHelperState(bot);
  f.complete(); await f.observe();
  assert.equal(f.events().length, 1);
  assert.equal(f.events()[0].executionCancelled, true);
  assert.equal(f.events()[0].state, 'observed');
  assert.equal(f.bots.completionEventPermitted(f.bot.id, f.events()[0]), false);
  assert.deepEqual(f.forbidden, []);
});

for (const duplicate of [false, true]) test(`production unique source resolver ${duplicate ? 'rejects duplicate sessions' : 'observes the exact private session'}`, async t => {
  const f = fixture(t); f.complete();
  const providerRoot = path.join(path.dirname(f.file), 'provider'); fs.mkdirSync(providerRoot);
  const transcript = path.join(providerRoot, `rollout-${f.helper.sessionId}.jsonl`);
  fs.renameSync(f.file, transcript);
  if (duplicate) {
    fs.mkdirSync(path.join(providerRoot, 'duplicate'));
    fs.copyFileSync(transcript, path.join(providerRoot, 'duplicate', path.basename(transcript)));
  }
  const prior = PATHS.codexSessions;
  PATHS.codexSessions = providerRoot;
  try { await f.observe({ readOfflineLifecycle: readOfflineCodexCompletion }); }
  finally { PATHS.codexSessions = prior; }
  assert.equal(f.events().length, duplicate ? 0 : 1);
  assert.deepEqual(f.forbidden, []);
});

for (const mode of ['exact', 'new-generation', 'changed-claim', 'missing-claim']) test(`offline typed follow preserves ${mode} authority boundary`, async t => {
  const f = fixture(t), bot = f.bots.read(f.bot.id);
  const framed = '[exact private assignment D-aabbccdd]';
  const a = { version: 1, kind: 'owner-follow-delivery-v1', accepted: true, id: crypto.randomUUID(), claimId: crypto.randomUUID(),
    botId: bot.id, generationId: bot.generationId, issuingTurnId: crypto.randomUUID(), ownerMessageId: 'private-owner',
    requestIds: ['R-1'], paneId: f.helper.paneId, provider: 'codex', sessionId: f.helper.sessionId,
    deliveryId: 'D-aabbccdd', framedSha256: crypto.createHash('sha256').update(framed).digest('hex'),
    checkpoint: { ...f.helper.completionEnrollment, activeTurn: null } };
  const helper = { ...f.helper, followed: true, followAssignment: a,
    parentCaller: { generationId: a.generationId, issuingTurnId: a.issuingTurnId, taskClaimId: a.claimId } };
  bot.ownerTaskReturn = { claimId: a.claimId, messageId: a.ownerMessageId, generationId: a.generationId,
    requestIds: a.requestIds, taskAssignmentVersion: 1, state: 'produced-unverified', helperReturn: { issuingTurnId: a.issuingTurnId, state: 'granted' } };
  if (mode === 'new-generation') bot.generationId = crypto.randomUUID();
  if (mode === 'changed-claim') bot.ownerTaskReturn.claimId = crypto.randomUUID();
  if (mode === 'missing-claim') delete bot.ownerTaskReturn;
  f.bots.writeHelperState(bot); f.setHelpers([helper]);
  const row = (type, payload) => JSON.stringify({ timestamp: '2026-11-04T20:00:00Z', type, payload }) + '\n';
  fs.appendFileSync(f.file, row('event_msg', { type: 'task_started', turn_id: 'follow-turn' })
    + row('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: framed }] })
    + row('event_msg', { type: 'task_complete', turn_id: 'follow-turn', last_agent_message: 'Exact follow result.' }));
  const options = { readFollowCompletion: (h, pane) => readOwnerFollowCompletion(h, pane, { file: f.file }) };
  await f.observe(options);
  assert.equal(f.events().length, mode === 'exact' ? 1 : 0);
  if (mode === 'exact') {
    assert.equal(f.events()[0].identity.incarnation, a.id);
    assert.equal(f.events()[0].state, 'observed');
    await f.observe(options); assert.equal(f.events().length, 1);
  }
  assert.deepEqual(f.forbidden, []);
});
