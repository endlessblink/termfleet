import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { markItem as markRequirement, record as recordRequirements } from '../bridge/requirements.mjs';
import { admitQueuedOwner } from '../bridge/owner-request-admission.mjs';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function fixture(t) {
  const root = fs.mkdtempSync('/tmp/tf-owner-admission-'), home = path.join(root, 'home');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [dir, file] of [['.claude', '.credentials.json'], ['.codex', 'auth.json']]) {
    fs.mkdirSync(path.join(home, dir), { recursive: true }); fs.writeFileSync(path.join(home, dir, file), '{}');
  }
  const socket = path.join(root, 'daemon.sock'); fs.writeFileSync(socket, '');
  const bins = Object.fromEntries(['claude', 'codex'].map(provider => {
    const file = path.join(root, provider); fs.writeFileSync(file, '#!/bin/sh\nexit 91\n', { mode: 0o700 }); return [provider, file];
  }));
  const calls = []; let release, bots;
  const options = { dir: path.join(root, 'bots'), bins, checks: { home, socket }, fill: () => null,
    contextTokens: () => 0, notify: () => {}, run: async (runner, text) => {
      calls.push({ text, claim: structuredClone(bots.read(runner.id).ownerTaskReturn),
        scope: structuredClone(bots.read(runner.id).inflight?.workflowScope), requestIds: [...bots.running.get(runner.id).requestIds] });
      if (calls.length === 1) return new Promise(resolve => { release = resolve; });
      return { text: 'The second private note was inspected.' };
    } };
  const reopen = () => { bots = new Bots(options); bots.codexHome = home; bots.requirementsDir = path.join(root, 'requirements'); return bots; };
  reopen();
  bots.codexHome = home; bots.requirementsDir = path.join(root, 'requirements');
  for (const target of [bots.dir, bots.reqDir(), bots.ownerWordsBase, bots.codexHome, socket, ...Object.values(bins)])
    assert.ok(path.resolve(target).startsWith(root + path.sep), 'all storage and preflight inputs are private');
  const { bot } = bots.create({ name: 'Queued owner fixture', cwd: root, provider: 'codex', fallback: 'none' });
  const initial = bots.read(bot.id); initial.sessions.codex = 'private-parent-session'; bots.write(initial);
  const first = bots.send(bot.id, 'Inspect the first private note and describe it.', { owner: true, sendId: 'first-private-owner' });
  assert.equal(first.ok, true);
  for (let n = 0; n < 100 && !release; n++) await pause(2);
  assert.equal(typeof release, 'function');
  const original = structuredClone(bots.read(bot.id).ownerTaskReturn);
  const second = bots.send(bot.id, 'Inspect the separate second private note and describe it.', { owner: true, sendId: 'second-private-owner' });
  assert.equal(second.ok, true); assert.deepEqual(bots.read(bot.id).ownerTaskReturn, original, 'queueing B never refreshes A');
  const queue = () => bots.queues.entries(bot.id).find(row => row.of === second.message.id);
  assert.ok(queue());
  const settle = async () => {
    release({ text: 'The first private note was inspected.' });
    for (let n = 0; n < 300 && bots.running.has(bot.id); n++) await pause(2);
    assert.equal(bots.running.has(bot.id), false);
  };
  const wait = async () => { for (let n = 0; n < 300 && bots.running.has(bot.id); n++) await pause(2); assert.equal(bots.running.has(bot.id), false); };
  return { root, get bots() { return bots; }, reopen, wait, id: bot.id, first, second, original, calls, queue, settle };
}

test('a queued signed owner request receives its own current claim and retains the first factual result', async t => {
  const f = await fixture(t); await f.settle();
  assert.equal(f.calls.length, 2);
  const next = f.calls[1];
  assert.equal(next.claim.messageId, f.second.message.id);
  assert.notEqual(next.claim.claimId, f.original.claimId);
  assert.equal(next.claim.state, 'executing'); assert.equal(next.claim.helperReturn.state, 'granted');
  assert.deepEqual(next.scope, { kind: 'owner-request-v1', claimId: next.claim.claimId, originMessageId: f.second.message.id, requestIds: next.requestIds });
  assert.ok(f.bots.messages(f.id).some(row => row.role === 'bot' && row.text === 'The first private note was inspected.'));
});

async function waitingFixture(t) {
  const f = await fixture(t), bot = f.bots.read(f.id); bot.paused = true; f.bots.write(bot);
  await f.settle(); assert.equal(f.calls.length, 1);
  const fresh = f.bots.read(f.id); fresh.paused = false; f.bots.write(fresh);
  return f;
}

test('an upgraded legacy waiting task without an exact claim stays owed instead of acquiring retrospective authority', async t => {
  const f = await waitingFixture(t), entry = f.queue();
  f.bots.queues.change(f.id, entry, 'open', { ownerAdmission: null });
  f.reopen(); await f.bots.drain(f.id); await f.wait();
  assert.equal(f.calls.length, 1); assert.equal(f.queue().state, 'open');
  assert.match(f.queue().ownerAdmissionHold, /no confirmed execution admission/);
  assert.notEqual(f.bots.read(f.id).ownerTaskReturn.messageId, f.second.message.id);
});

test('a fresh standalone request can start after an idle legacy queue is held', async t => {
  const f = await waitingFixture(t), entry = f.queue();
  f.bots.queues.change(f.id, entry, 'open', { ownerAdmission: null });
  f.reopen(); await f.bots.drain(f.id);
  const fresh = f.bots.send(f.id, 'Inspect a newly authorized fourth private note.', { owner: true, sendId: 'fresh-after-legacy-hold' });
  assert.equal(fresh.ok, true); await f.wait();
  assert.equal(f.calls.length, 2); assert.equal(f.calls[1].claim.messageId, fresh.message.id);
  assert.equal(f.calls[1].scope.originMessageId, fresh.message.id); assert.equal(f.queue().state, 'open');
});

test('the ordinary queue retains a current valid legacy claim without minting another', async t => {
  const f = await waitingFixture(t), admitted = admitQueuedOwner(f.bots, f.id, [f.queue().words]);
  assert.equal(admitted.entryId, f.queue().id);
  const bot = f.bots.read(f.id), claimId = bot.ownerTaskReturn.claimId;
  delete bot.ownerTaskReturn.queuedOwner; f.bots.writeHelperState(bot);
  f.bots.queues.change(f.id, f.queue(), 'open', { ownerAdmission: null });
  const selected = admitQueuedOwner(f.bots, f.id, [f.queue().words]);
  assert.deepEqual(selected, { texts: [f.queue().words], entryId: null });
  assert.equal(f.bots.read(f.id).ownerTaskReturn.claimId, claimId);
});

test('legacy Claude queue selection is unchanged by the Codex owner admission guard', async t => {
  const f = await waitingFixture(t);
  f.bots.queues.change(f.id, f.queue(), 'open', { ownerAdmission: null });
  f.bots.providerState.setBot(f.id, { ...f.bots.providerState.bot(f.id), provider: 'claude', active: 'claude', fallback: null });
  assert.equal(f.bots.read(f.id).active, 'claude');
  assert.deepEqual(admitQueuedOwner(f.bots, f.id, [f.queue().words]), { texts: [f.queue().words], entryId: null });
});

test('duplicate waiting rows for the exact same owner are one admitted execution', async t => {
  const f = await fixture(t), words = f.queue().words;
  f.bots.queues.add(f.id, words);
  await f.settle();
  assert.equal(f.calls.length, 2); assert.equal(f.calls[1].claim.messageId, f.second.message.id);
  assert.equal(f.bots.queues.entries(f.id).filter(row => row.words === words).length, 0);
  assert.equal(f.bots.messages(f.id).filter(row => row.entry === 'waiting' && row.of === f.second.message.id && row.state === 'answered').length, 2);
});

for (const fault of ['foreign', 'cancelled']) test(`preflight ${fault} duplicate cannot enter or be recreated by the owner attempt`, async t => {
  const f = await fixture(t), duplicate = f.bots.queues.add(f.id, f.queue().words), preflight = f.bots.preflight.bind(f.bots);
  let changed = false;
  f.bots.preflight = (...args) => {
    if (!changed && f.bots.read(f.id).ownerTaskReturn?.messageId === f.second.message.id) {
      changed = true;
      const row = f.bots.queues.inHand(f.id).find(row => row.id === duplicate.id);
      if (fault === 'cancelled') f.bots.queues.change(f.id, row, 'cancelled');
      else f.bots.chat(f.id).replace(row.id, current => ({ ...current, of: 'foreign-after-admission', cause: { kind: 'routine', of: 'foreign-after-admission' } }));
    }
    return preflight(...args);
  };
  await f.settle(); assert.equal(changed, true); assert.equal(f.calls.length, 1);
  const rows = f.bots.messages(f.id).filter(row => row.entry === 'waiting');
  assert.equal(rows.length, 3, 'A plus the two original B rows; no replacement intent');
  assert.equal(rows.find(row => row.id === duplicate.id).state, fault === 'cancelled' ? 'cancelled' : 'open');
  assert.equal(f.queue().state, 'open');
});

for (const fault of ['pause', 'source']) test(`the final pre-dispatch ${fault} refusal retains the exact undispatched request`, async t => {
  const f = await fixture(t), turn = f.bots.turn.bind(f.bots); let changed = false;
  f.bots.turn = async (id, text) => {
    if (f.bots.running.get(id)?.ownerQueueEntryId) {
      changed = true;
      if (fault === 'pause') { const bot = f.bots.read(id); bot.paused = true; f.bots.write(bot); }
      else f.bots.chat(id).replace(f.second.message.id, row => ({ ...row, text: 'Changed source after preflight.' }));
    }
    return turn(id, text);
  };
  await f.settle(); assert.equal(changed, true); assert.equal(f.calls.length, 1);
  assert.equal(f.queue()?.state, 'open');
  assert.equal(f.bots.messages(f.id).some(row => row.entry === 'waiting' && row.of === f.second.message.id && row.state === 'answered'), false);
  assert.equal(f.bots.read(f.id).inflight, undefined);
});

test('a foreign waiting row with identical words cannot be taken under the owner grant', async t => {
  const f = await fixture(t), words = f.queue().words;
  const foreign = f.bots.queues.add(f.id, words, { of: 'private-foreign-source', cause: { kind: 'routine', of: 'private-foreign-source' } });
  await f.settle();
  assert.equal(f.calls.length, 1); assert.equal(f.queue().state, 'open');
  assert.ok(f.bots.queues.entries(f.id).some(row => row.id === foreign.id));
});

test('unrelated queued text is excluded from the owner grant and retains its separate turn', async t => {
  const f = await fixture(t), foreignText = 'Private routine observation that is outside the owner request.';
  f.bots.queues.add(f.id, foreignText, { of: 'private-routine', cause: { kind: 'routine', of: 'private-routine' } });
  await f.settle();
  assert.equal(f.calls.length, 3); assert.equal(f.calls[1].claim.messageId, f.second.message.id);
  assert.equal(f.calls[1].text.includes(foreignText), false); assert.equal(f.calls[2].text.includes(foreignText), true);
  assert.equal(f.calls[2].scope, undefined);
});

// TF-248 remains unresolved: mere independent C arrival still fails B's latest-owner check.
test('current latest-owner policy runs C but leaves the independent queued B unresolved', async t => {
  const f = await fixture(t), third = f.bots.send(f.id, 'Inspect the third private note under this new request.', { owner: true, sendId: 'third-private-owner' });
  assert.equal(third.ok, true);
  await f.settle();
  assert.equal(f.calls.length, 2); assert.equal(f.calls[1].claim.messageId, third.message.id);
  assert.equal(f.calls[1].text.includes(f.queue().words), false);
  assert.equal(f.queue().state, 'open'); assert.match(f.queue().ownerAdmission.hold, /identity changed/);
});

test('a failed owner-claim write retains the exact waiting intent without dispatch', async t => {
  const f = await waitingFixture(t), entry = structuredClone(f.queue()), write = f.bots.writeHelperState.bind(f.bots);
  f.bots.writeHelperState = bot => { if (bot.ownerTaskReturn?.messageId === f.second.message.id) throw Error('Private claim write fault'); return write(bot); };
  assert.deepEqual(admitQueuedOwner(f.bots, f.id, [entry.words]).texts, []);
  assert.equal(f.calls.length, 1); assert.equal(f.queue().state, 'open');
  assert.deepEqual(f.queue().ownerAdmission.core, entry.ownerAdmission.core);
  assert.notEqual(f.bots.read(f.id).ownerTaskReturn.messageId, f.second.message.id);
});

for (const fault of ['queue-write', 'queue-readback']) test(`restart after ${fault} reuses the exact persisted claim once`, async t => {
  const f = await waitingFixture(t), entry = structuredClone(f.queue()), change = f.bots.queues.change.bind(f.bots.queues);
  const read = f.bots.strictTaskChat.bind(f.bots); let saved = false;
  f.bots.queues.change = (id, row, state, patch) => {
    if (row.id === entry.id && patch?.ownerAdmission?.claimId) {
      if (fault === 'queue-write') throw Error('Private waiting receipt write fault');
      saved = true;
    }
    return change(id, row, state, patch);
  };
  f.bots.strictTaskChat = id => read(id).map(row => saved && row.id === entry.id ? { ...row, ownerAdmission: null } : row);
  assert.deepEqual(admitQueuedOwner(f.bots, f.id, [entry.words]).texts, []);
  const claim = structuredClone(f.bots.read(f.id).ownerTaskReturn);
  assert.equal(claim.messageId, f.second.message.id); assert.equal(claim.state, 'accepted');
  assert.equal(f.queue().state, 'open'); assert.equal(f.calls.length, 1);
  f.reopen();
  await f.bots.drain(f.id); await f.wait();
  assert.equal(f.calls.length, 2); assert.equal(f.calls[1].claim.claimId, claim.claimId);
  assert.deepEqual(f.calls[1].claim.queuedOwner, claim.queuedOwner);
  f.reopen(); f.bots.resumeInterrupted(f.id); await f.wait();
  assert.equal(f.calls.length, 2, 'settled work is never minted or executed again');
});

for (const fence of ['before-issuing', 'reopened-before-clear', 'issued']) test(`restart at ${fence} never creates a replacement unscoped owner turn`, async t => {
  const f = await waitingFixture(t), admitted = admitQueuedOwner(f.bots, f.id, [f.queue().words]);
  const claimId = f.bots.read(f.id).ownerTaskReturn.claimId, entryId = admitted.entryId;
  f.bots.queues.take(f.id, admitted.texts); f.bots.queues.run(f.id, Date.now());
  const bot = f.bots.read(f.id); bot.inflight = { text: admitted.texts[0], at: Date.now(), ownerQueueEntryId: entryId };
  if (fence === 'issued') { bot.ownerTaskReturn.state = 'executing'; bot.ownerTaskReturn.helperReturn.issuingTurnId = 'private-issued-fence'; bot.inflight.issuingTurnId = 'private-issued-fence'; }
  f.bots.writeHelperState(bot);
  if (fence === 'reopened-before-clear') f.bots.queues.change(f.id, f.bots.queues.inHand(f.id)[0], 'open');
  f.reopen(); f.bots.resumeInterrupted(f.id); await f.wait();
  const rows = f.bots.messages(f.id).filter(row => row.entry === 'waiting');
  assert.equal(rows.length, 2, 'only the original A and B waiting rows exist');
  if (fence === 'issued') { assert.equal(f.calls.length, 1); assert.equal(f.bots.read(f.id).inflight.ownerQueueEntryId, entryId); }
  else { assert.equal(f.calls.length, 2); assert.equal(f.calls[1].claim.claimId, claimId); assert.equal(f.calls[1].scope?.originMessageId, f.second.message.id); }
});

for (const fault of ['before-write', 'after-write']) test(`an unconfirmed dispatch fence ${fault} never reaches the caller or run`, async t => {
  const f = await fixture(t), write = f.bots.write.bind(f.bots); let failed = false, issued = 0;
  f.bots.callerIssuer = () => { issued++; return null; };
  f.bots.write = (bot, options) => {
    if (bot.inflight?.ownerQueueEntryId && bot.inflight.issuingTurnId && !failed) {
      failed = true; if (fault === 'after-write') write(bot, options); return false;
    }
    return write(bot, options);
  };
  await f.settle(); assert.equal(failed, true); assert.equal(issued, 0); assert.equal(f.calls.length, 1); assert.equal(f.queue().state, 'open');
  const claimId = f.bots.read(f.id).ownerTaskReturn.claimId;
  f.reopen(); f.bots.resumeInterrupted(f.id); await f.wait();
  if (fault === 'after-write') assert.equal(f.calls.length, 1, 'an issued/uncertain fence is never replayed');
  else { await f.bots.drain(f.id); await f.wait(); assert.equal(f.calls.length, 2); assert.equal(f.calls[1].claim.claimId, claimId); }
  assert.equal(f.bots.messages(f.id).filter(row => row.entry === 'waiting').length, 2);
});

for (const fault of ['cancelled', 'stop', 'generation', 'provider', 'canonical-missing', 'canonical-changed', 'payload', 'canonical-payload', 'intent-missing', 'foreign-origin', 'revoked-request', 'approval']) {
  test(`queued owner admission holds ${fault} authority without dispatching B`, async t => {
    const f = await fixture(t);
    if (fault === 'cancelled') f.bots.retract(f.id, f.second.message.id);
    if (fault === 'stop') { const bot = f.bots.read(f.id); bot.coordinationReportStopId = 'later-private-stop'; f.bots.writeHelperState(bot); }
    if (fault === 'generation') { const bot = f.bots.read(f.id); const previousGeneration = bot.generationId; bot.generationId = 'later-private-generation'; assert.equal(f.bots.writeHelperState(bot, { previousGeneration }), true); }
    if (fault === 'provider') f.bots.providerState.setBot(f.id, { ...f.bots.providerState.bot(f.id), fallback: 'claude' });
    if (fault === 'canonical-missing') f.bots.chat(f.id).erase(f.second.message.id, { id: f.second.message.id, role: 'operator', deleted: { cancelled: true } });
    if (fault === 'canonical-changed') f.bots.chat(f.id).replace(f.second.message.id, row => ({ ...row, text: 'Different private owner words.' }));
    if (fault === 'foreign-origin') f.bots.chat(f.id).replace(f.second.message.id, row => ({ ...row, origin: 'routine', from: { kind: 'routine', id: 'foreign' } }));
    if (fault === 'payload') f.bots.queues.change(f.id, f.queue(), 'open', { words: 'Different queued execution payload.' });
    if (fault === 'canonical-payload') f.bots.chat(f.id).replace(f.queue().id, row => ({ ...row, words: 'Changed canonical execution payload.' }));
    if (fault === 'intent-missing') f.bots.queues.change(f.id, f.queue(), 'open', { ownerAdmission: null });
    if (fault === 'revoked-request') for (const id of f.bots.handed.get(f.second.message.id).items) {
      const marked = markRequirement({ id, status: 'dropped', note: 'Private cancellation fixture', by: 'fixture' }, { dir: f.bots.reqDir() });
      recordRequirements(marked.events, { dir: f.bots.reqDir() });
    }
    if (fault === 'approval') f.bots.append(f.id, { role: 'bot', text: 'Allow the private action?', question: { title: 'Private approval', options: ['Allow', 'Keep waiting'] } });
    await f.settle();
    assert.equal(f.calls.length, 1, `${fault} cannot obtain a fresh model dispatch`);
    assert.notEqual(f.bots.read(f.id).ownerTaskReturn?.messageId, f.second.message.id);
    if (!['cancelled', 'generation'].includes(fault)) assert.ok(f.queue(), 'held work remains in its canonical waiting entry');
    if (fault === 'canonical-payload') assert.equal(f.bots.strictTaskChat(f.id).find(row => row.id === f.queue().id).words, 'Changed canonical execution payload.');
  });
}
