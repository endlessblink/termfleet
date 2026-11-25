import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { Bots } from '../bridge/bots.mjs';
import { checkBotEvents } from '../bridge/bot-events.mjs';

async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-lifecycle-admission-'));
  const socket=path.join(dir,'fixture-daemon.sock'),daemon=net.createServer(connection=>connection.end());
  await new Promise((resolve,reject)=>{daemon.once('error',reject);daemon.listen(socket,resolve);});
  t.after(async()=>{await new Promise(resolve=>daemon.close(resolve));fs.rmSync(dir,{recursive:true,force:true});});
  const bins={};
  for(const provider of ['claude','codex']) {
    const folder=path.join(dir,provider==='claude'?'.claude':'.codex');fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder,provider==='claude'?'.credentials.json':'auth.json'),'{}');
    bins[provider]=path.join(dir,provider);fs.writeFileSync(bins[provider],'#!/bin/sh\nexit 99\n',{mode:0o700});
  }
  // Preflight sees only owned fixture credentials, executables and a real private
  // socket. Provider execution remains the injected lifecycle-controlled runner.
  const bots = new Bots({ dir: path.join(dir, 'bots'), bins, run: async () => ({ text: 'ok' }), checks: { home: dir,socket } });
  const { bot } = bots.create({ name: 'Lifecycle fixture', cwd: dir });
  assert.equal(fs.statSync(socket).isSocket(),true);
  assert.deepEqual(bots.preflight(bot),{ok:true,problems:[]},'owned fixture facts must satisfy real preflight before lifecycle assertions');
  return { bots, id: bot.id };
}

test('a provider result from before removal cannot enter the explicitly restored conversation', async t => {
  const { bots, id } = await fixture(t);
  for (const [folder, file] of [['.claude', '.credentials.json'], ['.codex', 'auth.json']]) {
    fs.mkdirSync(path.join(bots.checks.home, folder), { recursive: true });
    fs.writeFileSync(path.join(bots.checks.home, folder, file), '{}');
  }
  let finish, started;
  const entered = new Promise(resolve => { started = resolve; });
  bots.run = async () => { started(); return new Promise(resolve => { finish = resolve; }); };
  bots.send(id, 'Tell me the current status');
  await entered;
  bots.archive(id);
  bots.restore(id);
  finish({ text: 'Obsolete provider result' });
  for (let i = 0; i < 100 && bots.running.has(id); i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(bots.messages(id).some(row => row.text === 'Obsolete provider result'), false);
  assert.equal(bots.read(id).inflight, undefined);
});

test('a stale write cannot recreate an intentionally archived bot, including after restart', async t => {
  const { bots, id } = await fixture(t);
  const stale = bots.read(id);
  assert.equal(bots.archive(id).ok, true);
  bots.write({ ...stale, name: 'Late asynchronous result' });
  assert.equal(bots.read(id), null);
  const restarted = new Bots({ dir: bots.dir, checks: { home: os.tmpdir() } });
  restarted.write(stale);
  assert.equal(restarted.read(id), null);
  assert.equal(fs.existsSync(bots.folder(id)), false);
  assert.equal(restarted.archived().length, 1);
});

test('explicit restore admits a new incarnation and refuses writes from the old one', async t => {
  const { bots, id } = await fixture(t);
  const stale = bots.read(id);
  bots.append(id, { role: 'operator', text: 'Keep this conversation' });
  bots.archive(id);
  assert.equal(bots.restore(id).ok, true);
  const restored = bots.read(id);
  assert.notEqual(restored.generationId, stale.generationId);
  bots.write({ ...stale, name: 'Stale callback' });
  assert.equal(bots.read(id).name, restored.name);
  assert.equal(bots.read(id).generationId, restored.generationId);
  assert.ok(bots.messages(id).some(row => row.text === 'Keep this conversation'));
  bots.write({ ...restored, name: 'New owner edit' });
  assert.equal(bots.read(id).name, 'New owner edit');
});

test('a removed bot cannot be recreated by a stale writer', async t => {
  const { bots, id } = await fixture(t);
  const stale = bots.read(id);
  bots.remove(id);
  bots.write(stale);
  assert.equal(bots.read(id), null);
  assert.equal(fs.existsSync(bots.folder(id)), false);
});

test('appending after archive is refused without creating a new conversation', async t => {
  const { bots, id } = await fixture(t);
  bots.archive(id);
  assert.equal(bots.append(id, { role: 'bot', text: 'Late reply' }), null);
  assert.equal(fs.existsSync(bots.folder(id)), false);
});

for (const action of ['stop', 'archive-restore']) {
  test(`an in-flight quick reply cannot publish or forward after ${action}`, async t => {
    const { bots, id } = await fixture(t);
    bots.available = () => true;
    let finish, started;
    const entered = new Promise(resolve => { started = resolve; });
    bots.side = async () => { started(); return new Promise(resolve => { finish = resolve; }); };
    const forwarded = [], notified = [];
    bots.handOn = (...args) => { forwarded.push(args); return { state: 'queued' }; };
    bots.notify = note => notified.push(note);
    bots.running.set(id, { startedAt: Date.now(), task: 'Current work', steps: [] });
    bots.sides.set(id, { busy: false, pending: [{ msgId: 'old-question', text: 'How is it going?', at: Date.now() }] });
    const pending = bots.sideLoop(id);
    await entered;
    if (action === 'stop') bots.stop(id);
    else { bots.archive(id); bots.restore(id); }
    finish({ text: 'REPLY: Obsolete side answer.\nPASS_ON: yes' });
    await pending;
    assert.equal(bots.messages(id).some(row => row.side), false, 'cancelled generation must not publish');
    assert.equal(forwarded.length, 0, 'cancelled generation must not forward old input');
    assert.equal(notified.length, 0);
    assert.equal(bots.read(id).sideNotes, undefined);
  });
}

test('discarding a stale quick reply still answers newer input in the restored generation', async t => {
  const { bots, id } = await fixture(t);
  bots.available = () => true;
  let finish, started, calls = 0;
  const entered = new Promise(resolve => { started = resolve; });
  bots.side = async () => {
    if (++calls > 1) return { text: 'REPLY: Current side answer.\nPASS_ON: no' };
    started(); return new Promise(resolve => { finish = resolve; });
  };
  bots.running.set(id, { startedAt: Date.now(), task: 'Earlier work', steps: [] });
  bots.sides.set(id, { busy: false, pending: [{ msgId: 'old-question', text: 'Earlier status?', at: Date.now() }] });
  const pending = bots.sideLoop(id);
  await entered;
  bots.archive(id); bots.restore(id);
  bots.running.set(id, { startedAt: Date.now(), task: 'Current work', steps: [] });
  bots.sideAnswer(id, { msgId: 'new-question', text: 'Current status?', at: Date.now() });
  finish({ text: 'REPLY: Obsolete side answer.\nPASS_ON: no' });
  await pending;
  assert.deepEqual(bots.messages(id).filter(row => row.side).map(row => row.text), ['Current side answer.']);
  assert.deepEqual(bots.read(id).sideNotes.map(note => note.reply), ['Current side answer.']);
});

test('a held quick reply retains its full rejected draft while forwarding original input', async t => {
  const { bots, id } = await fixture(t);
  bots.available = () => true;
  const draft = 'I fixed the missing button.';
  bots.side = async () => ({ text: `REPLY: ${draft}\nPASS_ON: no` });
  const input = { msgId: 'owner-question', text: 'How is the button repair going?', at: Date.now() };
  const forwarded = [];
  bots.handOn = (_id, entry) => { forwarded.push(entry); return { state: 'queued' }; };
  bots.running.set(id, { startedAt: Date.now(), task: 'Current work', steps: [] });
  bots.sides.set(id, { busy: false, pending: [input] });
  await bots.sideLoop(id);
  const held = bots.messages(id).filter(row => row.publication?.state === 'rejected');
  assert.equal(held.length, 1);
  assert.equal(held[0].publication.draft, draft);
  assert.equal(held[0].publication.stage, 'side-testing-handoff');
  assert.equal(bots.messages(id).some(row => row.side), false);
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].text, input.text);
});

test('Stop invokes the owned-helper host with cancelled turn identity and preserves delivered evidence', async t => {
  const { bots, id } = await fixture(t), calls = [];
  bots.stopOwnedHelpers = async snapshot => { calls.push(snapshot); return []; };
  bots.append(id, { id: 'owner-stop-scope', role: 'operator', text: 'Work on this request' });
  bots.running.set(id, { turnId: 'issuing-turn', requestIds: ['R-1'] });
  const bot = bots.read(id);
  bot.helperEvents = { delivered: { state: 'delivered', text: 'Retain delivered evidence', continuation: { attempts: 1, state: 'owed' } } };
  bots.write(bot);
  bots.stop(id);
  await Promise.resolve();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].ownerMessageId, 'owner-stop-scope');
  assert.equal(calls[0].scopes[0].issuingTurnId, 'issuing-turn');
  assert.deepEqual(calls[0].scopes[0].requestIds, ['R-1']);
  const event = bots.read(id).helperEvents.delivered;
  assert.equal(event.state, 'delivered', 'transport receipt survives cancellation');
  assert.equal(event.continuation.state, 'cancelled');
  assert.equal(event.continuation.attempts, 1, 'Stop never resets the review budget');
});

test('screen follow completion after Stop remains visible without waking the stopped owner scope', async t => {
  const { bots, id } = await fixture(t);
  bots.append(id, { role: 'operator', id: 'owner-stop-scope', text: 'Watch this assigned work.' });
  fs.writeFileSync(path.join(bots.folder(id), 'helpers.json'), JSON.stringify([{ paneId: 'followed-helper', provider: 'claude', at: Date.now(), followed: true }]));
  let drains = 0;
  bots.drain = () => { drains++; };
  bots.stop(id);
  const look = () => checkBotEvents({ bots, seen: new Map(), panes: [{ id: 'followed-helper', provider: 'claude', turn: 'idle' }], readAsk: async () => null });
  await look();
  assert.ok(bots.messages(id).some(row => row.pane === 'followed-helper' && row.system === 'finished'));
  assert.equal(drains, 0);
  assert.equal(bots.queues.get(id).length, 0);
  assert.equal(bots.wake(id, 'The old work order remains open.', 'order-open').skipped, 'owner stopped this work');
  bots.append(id, { role: 'operator', id: 'new-owner-scope', text: 'Resume the requested work.' });
  assert.equal(bots.wake(id, 'New requested work.', 'helper-finished').ok, true);
  assert.equal(drains, 1);
});
