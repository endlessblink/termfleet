import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Bots } from '../bridge/bots.mjs';
import { markItem as markRequirement, record as recordRequirements } from '../bridge/requirements.mjs';
import { admitQueuedOwner } from '../bridge/owner-request-admission.mjs';
import { workflowScopeCurrent } from '../../scripts/lib/bot-caller.mjs';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function fixture(t, { businessWork = false } = {}) {
  const root = fs.mkdtempSync('/tmp/tf-owner-admission-'), home = path.join(root, 'home');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [dir, file] of [['.claude', '.credentials.json'], ['.codex', 'auth.json']]) {
    fs.mkdirSync(path.join(home, dir), { recursive: true }); fs.writeFileSync(path.join(home, dir, file), '{}');
  }
  const socket = path.join(root, 'daemon.sock'); fs.writeFileSync(socket, '');
  const bins = Object.fromEntries(['claude', 'codex'].map(provider => {
    const file = path.join(root, provider); fs.writeFileSync(file, '#!/bin/sh\nexit 91\n', { mode: 0o700 }); return [provider, file];
  }));
  const work = Object.fromEntries(['B', 'C'].map(label => {
    const input = path.join(root, `${label}.input`), output = path.join(root, `${label}.sha256`);
    fs.writeFileSync(input, `Private ${label} input with independent nonce ${label}-7291.`);
    return [label, { input, output, words: `Read ${input} and write its SHA-256 once to ${output}.` }];
  }));
  const calls = []; let release, bots;
  const options = { dir: path.join(root, 'bots'), bins, checks: { home, socket }, fill: () => null,
    contextTokens: () => 0, notify: () => {}, run: async (runner, text) => {
      calls.push({ text, claim: structuredClone(bots.read(runner.id).ownerTaskReturn),
        scope: structuredClone(bots.read(runner.id).inflight?.workflowScope), requestIds: [...bots.running.get(runner.id).requestIds] });
      if (calls.length === 1) return new Promise(resolve => { release = resolve; });
      if (businessWork) {
        const completed = [];
        const current = bots.read(runner.id), scope = current.inflight?.workflowScope;
        const authorized = scope && workflowScopeCurrent({ id: runner.id, generationId: current.generationId, provider: 'codex',
          sessionId: current.sessions.codex, issuingTurnId: current.inflight.issuingTurnId, workflowScope: scope }, current,
        bots.strictTaskChat(runner.id), { ownerWordsBase: bots.ownerWordsBase });
        // This lightweight runner exercises the real caller predicate; native tool proof is a separate gate.
        for (const [label, task] of Object.entries(work)) if (authorized && text.includes(task.words)) {
          const hash = createHash('sha256').update(fs.readFileSync(task.input)).digest('hex');
          fs.appendFileSync(task.output, hash + '\n'); completed.push(`The digest for private note ${label} was saved.`);
        }
        return { text: completed.join(' ') || 'The separate observation was read.' };
      }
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
  const second = bots.send(bot.id, businessWork ? work.B.words : 'Inspect the separate second private note and describe it.', { owner: true, sendId: 'second-private-owner' });
  assert.equal(second.ok, true); assert.deepEqual(bots.read(bot.id).ownerTaskReturn, original, 'queueing B never refreshes A');
  const queue = () => bots.queues.entries(bot.id).find(row => row.of === second.message.id);
  assert.ok(queue());
  const settle = async () => {
    release({ text: 'The first private note was inspected.' });
    for (let n = 0; n < 300 && bots.running.has(bot.id); n++) await pause(2);
    assert.equal(bots.running.has(bot.id), false);
  };
  const wait = async () => { for (let n = 0; n < 300 && bots.running.has(bot.id); n++) await pause(2); assert.equal(bots.running.has(bot.id), false); };
  return { root, work, get bots() { return bots; }, reopen, wait, id: bot.id, first, second, original, calls, queue, settle };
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

for (const wake of ['same process', 'restart', 'stop', 'cancel']) test(`a fresh owner task saved during shutdown keeps prospective authority (${wake})`, async t => {
  const f = await fixture(t); await f.settle();
  const { bot } = f.bots.create({ name: 'Private shutdown intake', cwd: f.root, provider: 'codex', fallback: 'none' });
  const output = path.join(f.root, 'shutdown.sha256'), calls = [];
  const words = `Read ${f.work.B.input} and write its SHA-256 once to ${output}.`;
  const installRunner = () => { f.bots.run = async (runner, text) => {
    const current = f.bots.read(runner.id), scope = current.inflight?.workflowScope;
    assert.equal(workflowScopeCurrent({ id: runner.id, generationId: current.generationId, provider: 'codex',
      sessionId: current.sessions.codex, issuingTurnId: current.inflight.issuingTurnId, workflowScope: scope }, current,
    f.bots.strictTaskChat(runner.id), { ownerWordsBase: f.bots.ownerWordsBase }), true);
    assert.ok(text.includes(words)); calls.push(current.ownerTaskReturn.claimId);
    fs.writeFileSync(output, createHash('sha256').update(fs.readFileSync(f.work.B.input)).digest('hex') + '\n', { flag: 'wx' });
    return { text: 'The private shutdown digest was saved.' };
  }; };
  installRunner(); f.bots.closing = true;
  const sent = f.bots.send(bot.id, words, { owner: true, sendId: 'private-shutdown-owner' });
  assert.equal(sent.ok, true);
  const entry = f.bots.queues.entries(bot.id).find(row => row.of === sent.message.id);
  assert.ok(entry?.ownerAdmission, 'fresh shutdown intake must save prospective intent before returning');
  assert.equal(entry.state, 'open'); assert.equal(entry.ownerAdmission.claimId, undefined);
  assert.equal(f.bots.read(bot.id).ownerTaskReturn, undefined); assert.deepEqual(calls, []);
  if (wake === 'stop') f.bots.stop(bot.id);
  if (wake === 'cancel') f.bots.queues.change(bot.id, entry, 'cancelled');
  if (wake === 'restart') { f.reopen(); installRunner(); f.bots.resumeInterrupted(); }
  else f.bots.closing = false;
  f.bots.kick(bot.id);
  for (let n = 0; n < 300 && f.bots.running.has(bot.id); n++) await pause(2);
  assert.equal(f.bots.running.has(bot.id), false);
  if (wake === 'stop' || wake === 'cancel') {
    assert.deepEqual(calls, []); assert.equal(fs.existsSync(output), false);
    assert.equal(f.bots.read(bot.id).ownerTaskReturn, undefined);
    return;
  }
  assert.equal(calls.length, 1);
  assert.equal(fs.readFileSync(output, 'utf8'), createHash('sha256').update(fs.readFileSync(f.work.B.input)).digest('hex') + '\n');
  const canonical = f.bots.strictTaskChat(bot.id), saved = canonical.find(row => row.id === entry.id);
  assert.equal(saved.state, 'answered'); assert.equal(saved.ownerAdmission.claimId, calls[0]);
  assert.deepEqual(canonical.filter(row => row.role === 'bot').map(row => row.text), ['The private shutdown digest was saved.']);
  f.reopen(); installRunner(); f.bots.resumeInterrupted(); f.bots.kick(bot.id); await pause(10);
  assert.equal(calls.length, 1); assert.equal(f.bots.queues.entries(bot.id).length, 0);
});

async function waitingFixture(t) {
  const f = await fixture(t), bot = f.bots.read(f.id); bot.paused = true; f.bots.write(bot);
  await f.settle(); assert.equal(f.calls.length, 1);
  const fresh = f.bots.read(f.id); fresh.paused = false; f.bots.write(fresh);
  return f;
}

async function batchFixture(t, waiting = false) {
  const f = await fixture(t, { businessWork: true });
  const third = f.bots.send(f.id, f.work.C.words, { owner: true, sendId: 'third-private-owner' });
  assert.equal(third.ok, true); assert.deepEqual(f.bots.read(f.id).ownerTaskReturn, f.original);
  const leaders = () => [f.second, third].map(result => f.bots.queues.entries(f.id).find(row => row.of === result.message.id && row.ownerAdmission));
  if (waiting) {
    const bot = f.bots.read(f.id); bot.paused = true; f.bots.write(bot); await f.settle();
    const fresh = f.bots.read(f.id); fresh.paused = false; f.bots.write(fresh);
  }
  return Object.assign(f, { third, leaders });
}

function assertBatchWork(f) {
  for (const task of Object.values(f.work)) {
    assert.equal(fs.existsSync(task.output), true, `the requested work must produce ${path.basename(task.output)}`);
    assert.equal(fs.readFileSync(task.output, 'utf8'), createHash('sha256').update(fs.readFileSync(task.input)).digest('hex') + '\n');
  }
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

test('independent queued B and C complete their original private work once under one exact batch', async t => {
  const f = await batchFixture(t), third = f.third;
  await f.settle();
  assertBatchWork(f);
  assert.equal(f.calls.length, 2); assert.equal(f.calls[1].claim.messageId, third.message.id);
  assert.deepEqual(f.calls[1].claim.ownerBatch.origins.map(origin => origin.messageId), [f.second.message.id, third.message.id]);
  const replies = f.bots.messages(f.id).filter(row => row.role === 'bot');
  assert.equal(replies.filter(row => row.text === 'The first private note was inspected.').length, 1);
  assert.equal(replies.filter(row => row.text === 'The digest for private note B was saved. The digest for private note C was saved.').length, 1);
  assert.equal(f.bots.queues.entries(f.id).length, 0);
  const saved = Object.values(f.work).map(task => fs.readFileSync(task.output, 'utf8'));
  f.reopen(); f.bots.resumeInterrupted(f.id); await f.bots.drain(f.id); await f.wait();
  assert.equal(f.calls.length, 2); assert.deepEqual(Object.values(f.work).map(task => fs.readFileSync(task.output, 'utf8')), saved);
});

test('a batch binds every same-origin duplicate and uses the earliest original expiry', async t => {
  const f = await batchFixture(t), leaders = f.leaders(), expiry = Date.now() + 30000;
  const first = leaders[0]; f.bots.queues.change(f.id, first, 'open', { ownerAdmission: { ...first.ownerAdmission, core: { ...first.ownerAdmission.core, expiresAt: expiry } } });
  const ids = leaders.map(row => [row.id, f.bots.queues.add(f.id, row.words, { of: row.of, cause: row.cause }).id]);
  await f.settle(); assertBatchWork(f); assert.equal(f.calls.length, 2);
  const claim = f.calls[1].claim;
  assert.equal(claim.helperReturn.expiresAt, expiry); assert.deepEqual(claim.queuedOwner.members.map(member => member.entryIds), ids);
  assert.deepEqual(claim.queuedOwner.entryIds, [ids[0][0], ids[1][0], ids[0][1], ids[1][1]], 'global consumed IDs retain waiting order while members retain origin order');
  const rows = f.bots.messages(f.id).filter(row => ids.flat().includes(row.id));
  assert.equal(rows.length, 4); assert.ok(rows.every(row => row.state === 'answered'));
  assert.ok(rows.filter(row => row.ownerAdmission).every(row => row.ownerAdmission.claimId === claim.claimId));
  assert.equal(new Set(rows.map(row => row.turnAt)).size, 1);
});

for (const fault of ['missing-intent', 'payload', 'source', 'deleted', 'signature', 'expired', 'dropped', 'context', 'foreign-duplicate']) {
  test(`batch refuses invalid B ${fault} without transferring B's work to C`, async t => {
    const f = await batchFixture(t), first = f.leaders()[0];
    if (fault === 'missing-intent') f.bots.queues.change(f.id, first, 'open', { ownerAdmission: null });
    if (fault === 'payload') f.bots.queues.change(f.id, first, 'open', { words: 'Changed private payload.' });
    if (fault === 'source') f.bots.chat(f.id).replace(f.second.message.id, row => ({ ...row, text: 'Changed private source.' }));
    if (fault === 'deleted') f.bots.chat(f.id).erase(f.second.message.id, { id: f.second.message.id, role: 'operator', deleted: { cancelled: true } });
    if (fault === 'signature') {
      const file = path.join(f.bots.ownerWordsBase, 'owner-words.jsonl');
      const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
      fs.writeFileSync(file, rows.filter(row => row.id !== f.second.message.id).map(row => JSON.stringify(row)).join('\n') + '\n');
    }
    if (fault === 'expired') f.bots.queues.change(f.id, first, 'open', { ownerAdmission: { ...first.ownerAdmission, core: { ...first.ownerAdmission.core, expiresAt: Date.now() - 1 } } });
    if (['dropped', 'context'].includes(fault)) for (const id of first.ownerAdmission.core.requestIds) {
      const marked = markRequirement({ id, status: fault, note: 'Private batch refusal fixture', by: 'fixture' }, { dir: f.bots.reqDir() });
      recordRequirements(marked.events, { dir: f.bots.reqDir() });
    }
    if (fault === 'foreign-duplicate') f.bots.queues.add(f.id, first.words, { of: 'foreign', cause: { kind: 'routine', of: 'foreign' } });
    await f.settle();
    assert.equal(fs.existsSync(f.work.B.output), false); assert.equal(fs.existsSync(f.work.C.output), true);
    assert.equal(f.calls.length, 2); assert.equal(f.calls[1].claim.ownerBatch, undefined);
    assert.equal(f.calls[1].text.includes(f.work.B.words), false); assert.ok(f.bots.queues.entries(f.id).some(row => row.id === first.id));
  });
}

for (const fault of ['stop', 'generation', 'provider', 'approval']) test(`batch refuses changed ${fault} before any queued business work`, async t => {
  const f = await batchFixture(t), bot = f.bots.read(f.id);
  if (fault === 'stop') { bot.coordinationReportStopId = 'batch-stop'; f.bots.writeHelperState(bot); }
  if (fault === 'generation') { const previousGeneration = bot.generationId; bot.generationId = 'batch-new-generation'; f.bots.writeHelperState(bot, { previousGeneration }); }
  if (fault === 'provider') f.bots.providerState.setBot(f.id, { ...f.bots.providerState.bot(f.id), fallback: 'claude' });
  if (fault === 'approval') f.bots.append(f.id, { role: 'bot', text: 'Allow the private action?', question: { title: 'Private approval', options: ['Allow', 'Keep waiting'] } });
  await f.settle(); assert.equal(f.calls.length, 1);
  assert.equal(fs.existsSync(f.work.B.output), false); assert.equal(fs.existsSync(f.work.C.output), false);
});

for (const fault of ['after-claim', 'after-first-leader', 'after-second-leader']) test(`batch restart ${fault} reuses only the identical accepted claim`, async t => {
  const f = await batchFixture(t, true), leaders = f.leaders(), change = f.bots.queues.change.bind(f.bots.queues);
  let writes = 0;
  f.bots.queues.change = (id, row, state, patch) => {
    if (patch?.ownerAdmission?.claimId) {
      writes++;
      if (fault === 'after-claim') throw Error('Private write failure before leaders');
      const value = change(id, row, state, patch);
      if (writes === (fault === 'after-first-leader' ? 1 : 2)) throw Error('Private failure after saved leader');
      return value;
    }
    return change(id, row, state, patch);
  };
  assert.equal(admitQueuedOwner(f.bots, f.id, f.bots.queues.get(f.id)).entryId, null);
  const claim = structuredClone(f.bots.read(f.id).ownerTaskReturn);
  assert.deepEqual(claim.ownerBatch.origins.map(origin => origin.messageId), [f.second.message.id, f.third.message.id]);
  f.reopen(); f.bots.resumeInterrupted(f.id); await f.wait();
  assertBatchWork(f); assert.equal(f.calls.length, 2); assert.equal(f.calls[1].claim.claimId, claim.claimId);
  assert.deepEqual(f.calls[1].claim.queuedOwner, claim.queuedOwner);
  assert.ok(leaders.every(leader => f.bots.messages(f.id).some(row => row.id === leader.id && row.state === 'answered')));
});

for (const fault of ['lost-marker', 'all-markers-lost', 'foreign-duplicate', 'cancelled-duplicate']) test(`accepted batch ${fault} at preflight cannot dispatch or replace its rows`, async t => {
  const f = await batchFixture(t), first = f.leaders()[0], duplicate = f.bots.queues.add(f.id, first.words, { of: first.of, cause: first.cause });
  const preflight = f.bots.preflight.bind(f.bots); let changed = false;
  f.bots.preflight = (...args) => {
    if (!changed && f.bots.read(f.id).ownerTaskReturn?.ownerBatch) {
      changed = true;
      const row = f.bots.strictTaskChat(f.id).find(item => item.id === (fault === 'lost-marker' ? first.id : duplicate.id));
      if (fault === 'lost-marker') f.bots.chat(f.id).replace(row.id, current => ({ ...current, ownerAdmission: null }));
      if (fault === 'all-markers-lost') for (const leader of f.leaders()) f.bots.chat(f.id).replace(leader.id, current => ({ ...current, ownerAdmission: null }));
      if (fault === 'foreign-duplicate') f.bots.chat(f.id).replace(row.id, current => ({ ...current, of: 'foreign', cause: { kind: 'routine', of: 'foreign' } }));
      if (fault === 'cancelled-duplicate') f.bots.queues.change(f.id, row, 'cancelled');
    }
    return preflight(...args);
  };
  await f.settle(); assert.equal(changed, true); assert.equal(f.calls.length, 1);
  assert.equal(fs.existsSync(f.work.B.output), false); assert.equal(fs.existsSync(f.work.C.output), false);
  assert.equal(f.bots.messages(f.id).filter(row => row.entry === 'waiting').length, 4);
  f.reopen(); f.bots.resumeInterrupted(f.id); await f.wait(); assert.equal(f.calls.length, 1);
});

for (const fence of ['before-issuing', 'reopened-before-clear', 'issued']) test(`batch restart at ${fence} preserves its exact attempt and effects boundary`, async t => {
  const f = await batchFixture(t, true), admitted = admitQueuedOwner(f.bots, f.id, f.bots.queues.get(f.id));
  const bot = f.bots.read(f.id), claimId = bot.ownerTaskReturn.claimId;
  f.bots.queues.take(f.id, admitted.texts); f.bots.queues.run(f.id, Date.now());
  bot.inflight = { text: admitted.texts.join('\n\n'), at: Date.now(), ownerQueueEntryId: admitted.entryId };
  if (fence === 'issued') { bot.inflight.issuingTurnId = 'private-batch-issued'; bot.ownerTaskReturn.state = 'executing'; bot.ownerTaskReturn.helperReturn.issuingTurnId = 'private-batch-issued'; }
  f.bots.writeHelperState(bot);
  if (fence === 'reopened-before-clear') for (const row of f.bots.queues.inHand(f.id)) f.bots.queues.change(f.id, row, 'open');
  f.reopen(); f.bots.resumeInterrupted(f.id); await f.wait();
  assert.equal(f.bots.messages(f.id).filter(row => row.entry === 'waiting').length, 3);
  if (fence === 'issued') { assert.equal(f.calls.length, 1); assert.equal(fs.existsSync(f.work.B.output), false); assert.equal(fs.existsSync(f.work.C.output), false); }
  else { assertBatchWork(f); assert.equal(f.calls.length, 2); assert.equal(f.calls[1].claim.claimId, claimId); }
});

for (const kind of ['answerTo', 'replyTo', 'correction']) test(`an intervening ${kind} is not silently bridged by an owner batch`, async t => {
  const f = await fixture(t, { businessWork: true });
  f.bots.append(f.id, { id: `private-${kind}`, role: 'operator', origin: 'owner', text: 'This changes the previous instruction.',
    ...(kind === 'correction' ? {} : { [kind]: 'private-earlier-row' }) });
  const third = f.bots.send(f.id, f.work.C.words, { owner: true, sendId: 'third-after-intervening' });
  assert.equal(third.ok, true); await f.settle();
  assert.equal(fs.existsSync(f.work.B.output), false); assert.equal(fs.existsSync(f.work.C.output), true);
  assert.equal(f.calls[1].claim.ownerBatch, undefined); assert.equal(f.calls[1].claim.messageId, third.message.id);
});

test('helper and correction debt stays outside the batch payload and permission', async t => {
  const f = await batchFixture(t), texts = ['Private helper observation.', 'Private correction debt.'];
  const helper = f.bots.queues.add(f.id, texts[0], { of: 'private-helper', cause: { kind: 'event', of: 'private-helper' } });
  const correction = f.bots.queues.add(f.id, texts[1], { of: 'private-correction', cause: { kind: 'message', of: 'private-correction' }, correctionOf: ['private-original'] });
  await f.settle(); assertBatchWork(f);
  const batch = f.calls[1]; assert.ok(texts.every(text => !batch.text.includes(text)));
  assert.equal(batch.claim.queuedOwner.entryIds.includes(helper.id), false); assert.equal(batch.claim.queuedOwner.entryIds.includes(correction.id), false);
  assert.equal(f.calls.length, 3); assert.equal(f.calls[2].scope, undefined);
});

test('late D after awaited preflight invalidates the existing batch without expanding its claim', async t => {
  const f = await batchFixture(t, true), turn = f.bots.turn.bind(f.bots); let saved, fourth;
  f.bots.turn = async (...args) => {
    if (!saved && f.bots.read(f.id).ownerTaskReturn?.ownerBatch) {
      saved = structuredClone(f.bots.read(f.id).ownerTaskReturn);
      fourth = f.bots.send(f.id, 'Inspect the separate fourth private note.', { owner: true, sendId: 'fourth-preflight' });
    }
    return turn(...args);
  };
  await f.bots.drain(f.id); await f.wait(); assert.equal(fourth.ok, true); assert.equal(f.calls.length, 1);
  assert.deepEqual(f.bots.read(f.id).ownerTaskReturn, saved);
  assert.equal(fs.existsSync(f.work.B.output), false); assert.equal(fs.existsSync(f.work.C.output), false);
  assert.ok(f.leaders().every(Boolean));
  await f.bots.drain(f.id); await f.wait(); assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].claim.messageId, fourth.message.id); assert.equal(f.calls[1].claim.ownerBatch, undefined);
  assert.equal(fs.existsSync(f.work.B.output), false); assert.equal(fs.existsSync(f.work.C.output), false);
});

test('late D after batch effects gets a separate claim and never repeats B or C', async t => {
  const f = await batchFixture(t), run = f.bots.run.bind(f.bots); let fourth;
  f.bots.run = async (...args) => {
    const result = await run(...args);
    if (!fourth && f.bots.read(f.id).ownerTaskReturn?.ownerBatch) fourth = f.bots.send(f.id, 'Inspect the separate fourth private note.', { owner: true, sendId: 'fourth-after-effects' });
    return result;
  };
  await f.settle(); assert.equal(fourth.ok, true); assertBatchWork(f); assert.equal(f.calls.length, 3);
  assert.deepEqual(f.calls[1].claim.ownerBatch.origins.map(origin => origin.messageId), [f.second.message.id, f.third.message.id]);
  assert.equal(f.calls[2].claim.messageId, fourth.message.id); assert.equal(f.calls[2].claim.ownerBatch, undefined);
  const saved = Object.values(f.work).map(task => fs.readFileSync(task.output, 'utf8'));
  f.reopen(); f.bots.resumeInterrupted(f.id); await f.wait(); assert.equal(f.calls.length, 3);
  assert.deepEqual(Object.values(f.work).map(task => fs.readFileSync(task.output, 'utf8')), saved);
});

test('more than 32 waiting origins cannot enter a single owner grant', async t => {
  const f = await batchFixture(t), sources = [f.second.message.id, f.third.message.id];
  for (let index = 0; index < 31; index++) {
    const sent = f.bots.send(f.id, `Inspect distinct private note number ${index + 4}.`, { owner: true, sendId: `bounded-origin-${index}` });
    assert.equal(sent.ok, true); sources.push(sent.message.id);
  }
  await f.settle(); assert.equal(f.calls.length, 2);
  const claim = f.calls[1].claim;
  assert.equal(claim.ownerBatch.origins.length, 32); assert.deepEqual(claim.ownerBatch.origins.map(origin => origin.messageId), sources.slice(1));
  assert.equal(fs.existsSync(f.work.B.output), false, 'the 33rd origin remains owed, never silently covered');
  assert.equal(f.queue().state, 'open');
});

test('a transient canonical selection read cannot move typed batch debt into provider recovery strings', async t => {
  const f = await batchFixture(t, true), originals = f.leaders().map(row => structuredClone(row));
  const read = f.bots.strictTaskChat.bind(f.bots); let failed = false;
  f.bots.strictTaskChat = id => {
    if (!failed && new Error().stack.includes('at admitQueuedOwner')) { failed = true; throw Error('Private selection read failure'); }
    return read(id);
  };
  await f.bots.drain(f.id); await f.wait(); assert.equal(failed, true); assert.equal(f.calls.length, 1);
  for (const original of originals) {
    const row = f.bots.messages(f.id).find(item => item.id === original.id);
    assert.equal(row.state, 'open'); assert.deepEqual(row.ownerAdmission.core, original.ownerAdmission.core);
  }
  assert.equal(f.bots.read(f.id).blocked, undefined);
  await f.bots.drain(f.id); await f.wait(); assertBatchWork(f); assert.equal(f.calls.length, 2);
});

for (const stage of ['exactIntent', 'Bots.ownerReturnScope', 'savedOwnerGroup']) test(`unavailable canonical ${stage} reads retain original batch debt and recover without a new attempt`, async t => {
  const f = await batchFixture(t, true), originals = f.leaders().map(row => structuredClone(row));
  if (stage === 'savedOwnerGroup') assert.ok(admitQueuedOwner(f.bots, f.id, f.bots.queues.get(f.id)).entryId);
  const claim = f.bots.read(f.id).ownerTaskReturn, read = f.bots.strictTaskChat.bind(f.bots); let failed = 0, unavailable = true;
  f.bots.strictTaskChat = id => {
    if (unavailable && new Error().stack.includes(`at ${stage}`)) { failed++; throw Error('Private canonical read unavailable'); }
    return read(id);
  };
  await f.bots.drain(f.id); await f.wait(); unavailable = false;
  assert.ok(failed > 0); assert.equal(f.calls.length, 1); assert.equal(f.bots.read(f.id).blocked, undefined);
  for (const original of originals) {
    const row = f.bots.messages(f.id).find(item => item.id === original.id);
    assert.equal(row.state, 'open'); assert.deepEqual(row.ownerAdmission.core, original.ownerAdmission.core);
  }
  await f.bots.drain(f.id); await f.wait(); assertBatchWork(f); assert.equal(f.calls.length, 2);
  if (stage === 'savedOwnerGroup') assert.equal(f.calls[1].claim.claimId, claim.claimId);
});

for (const wake of ['restart', 'kick']) for (const [boundary, fault, blocker = 'closing'] of [['preflight', 'read'], ['preflight', 'read', 'pause'], ['preflight', 'first-row-write'], ['final-gate', 'read'], ['final-gate', 'second-row-write'], ['final-gate', 'marker-clear-before'], ['final-gate', 'marker-clear-after']]) test(`refused batch ${boundary} ${blocker} retention ${fault} keeps exact unissued debt for ${wake}`, async t => {
  const f = await batchFixture(t, true), originals = f.leaders().map(row => structuredClone(row));
  const operation = f.bots[boundary === 'preflight' ? 'preflight' : 'turn'].bind(f.bots), read = f.bots.strictTaskChat.bind(f.bots);
  const change = f.bots.queues.change.bind(f.bots.queues), write = f.bots.write.bind(f.bots); let saved, failed = false, writes = 0;
  f.bots[boundary === 'preflight' ? 'preflight' : 'turn'] = (...args) => {
    if (!saved && f.bots.read(f.id).ownerTaskReturn?.ownerBatch) {
      if (blocker === 'pause') { const bot = f.bots.read(f.id); bot.paused = true; f.bots.write(bot); }
      else f.bots.closing = true;
      saved = structuredClone(f.bots.read(f.id).ownerTaskReturn);
    }
    return operation(...args);
  };
  f.bots.strictTaskChat = id => {
    if (fault === 'read' && !failed && new Error().stack.includes('at retainQueuedOwner')) { failed = true; throw Error('Private retention read failure'); }
    return read(id);
  };
  f.bots.queues.change = (...args) => {
    if (fault.endsWith('row-write') && args[2] === 'open' && new Error().stack.includes('at retainQueuedOwner')) {
      writes++;
      if (!failed && writes === (fault === 'first-row-write' ? 1 : 2)) { failed = true; throw Error('Private retention row failure'); }
    }
    return change(...args);
  };
  f.bots.write = (bot, options) => {
    if (fault.startsWith('marker-clear') && !failed && !bot.inflight && new Error().stack.includes('at retainQueuedOwner')) {
      failed = true; if (fault === 'marker-clear-after') write(bot, options); return false;
    }
    return write(bot, options);
  };
  await f.bots.drain(f.id); await f.wait(); assert.equal(failed, true); assert.equal(f.calls.length, 1);
  for (const original of originals) {
    const row = f.bots.messages(f.id).find(item => item.id === original.id);
    assert.ok(['open', 'taken', 'running'].includes(row.state), `unissued debt remains recoverable, not ${row.state}`);
    assert.deepEqual(row.ownerAdmission.core, original.ownerAdmission.core);
  }
  assert.deepEqual(f.bots.read(f.id).ownerTaskReturn, saved); assert.equal(f.bots.read(f.id).blocked, undefined);
  const bot = f.bots.read(f.id); bot.paused = false; f.bots.write(bot);
  if (wake === 'restart') { f.reopen(); f.bots.resumeInterrupted(f.id); }
  else { f.bots.closing = false; f.bots.kick(f.id); }
  await f.wait();
  if (blocker === 'pause') {
    assert.equal(saved.helperReturn.state, 'cancelled'); assert.equal(f.calls.length, 1);
    assert.equal(fs.existsSync(f.work.B.output), false); assert.equal(fs.existsSync(f.work.C.output), false);
  } else { assertBatchWork(f); assert.equal(f.calls.length, 2); assert.equal(f.calls[1].claim.claimId, saved.claimId); }
  assert.equal(f.bots.messages(f.id).filter(row => row.entry === 'waiting').length, 3);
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
