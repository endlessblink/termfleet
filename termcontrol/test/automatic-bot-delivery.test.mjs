import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { createAutomaticActionBarrier } from '../bridge/automation-pause.mjs';

const server = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
const moduleUrl = new URL('../bridge/automatic-bot-delivery.mjs', import.meta.url).href;
const id = 'aaaaaaaaaaaa', generationId = 'fixture-generation', pane = { id: `bot:${id}` };
const reference = { kind: 'routine', source_id: 'fixture-routine:occurrence-1', pane_id: pane.id };
const text = 'Synthetic automatic input';
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-auto-bot-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const botsDir = path.join(root, 'bots'), folder = path.join(botsDir, id);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'bot.json'), JSON.stringify({ id, generationId }));
  fs.writeFileSync(path.join(folder, 'chat.jsonl'), '');
  return { root, botsDir, folder };
}
function startup(root, exports = {}) {
  const start = server.indexOf('const automaticConfig ='), end = server.indexOf('const automaticInterval =', start);
  const context = { process: { env: { TC_CONFIG_DIR: root } }, path, os, createAutomaticActionBarrier, ...exports };
  vm.runInNewContext(server.slice(start, end) + '\nthis.barrier=automatic;', context);
  return context.barrier;
}
test('actual startup installs receiver recovery before constructing Bots', t => {
  const { root } = fixture(t); let options;
  startup(root, { createAutomaticActionBarrier: value => { options = value; return {}; },
    createAutomaticBotDeliveryResolver: () => () => null });
  assert.equal(typeof options.settleDelivery, 'function', 'startup must install exact receiver reconciliation');
});

test('send identity is deterministic and binds every occurrence and receiver dimension', async () => {
  const { prepareAutomaticBotDelivery: prepare } = await import(moduleUrl), bot = { id, generationId };
  const base = prepare(pane, text, reference, bot);
  assert.equal(prepare(pane, text, { ...reference }, { ...bot }).sendId, base.sendId);
  const changedPayload = prepare(pane, text + ' changed', reference, bot);
  assert.equal(changedPayload.sendId, base.sendId, 'one occurrence cannot acquire another receiver ID by changing its text');
  assert.notEqual(changedPayload.reference.bot_delivery.text_sha256, base.reference.bot_delivery.text_sha256);
  for (const changed of [prepare(pane, text, { ...reference, source_id: 'next-occurrence' }, bot),
    prepare(pane, text, { ...reference, kind: 'room' }, bot),
    prepare(pane, text, reference, { ...bot, generationId: 'restored-generation' }),
    prepare({ id: 'bot:bbbbbbbbbbbb' }, text, { ...reference, pane_id: 'bot:bbbbbbbbbbbb' }, { id: 'bbbbbbbbbbbb', generationId })])
    assert.notEqual(changed.sendId, base.sendId);
});

test('actual adapter crash after a durable receiver append settles on startup without replay', async t => {
  const f = fixture(t);
  // The child executes the real adapter and real Bots.send, then exits after
  // append reaches disk, before automatic.delivery can save its receipt.
  const script = `import fs from 'node:fs';import vm from 'node:vm';
    import {Bots} from ${JSON.stringify(new URL('../bridge/bots.mjs', import.meta.url).href)};
    import {createAutomaticActionBarrier} from ${JSON.stringify(new URL('../bridge/automation-pause.mjs', import.meta.url).href)};
    const delivery=await import(${JSON.stringify(moduleUrl)}).catch(()=>({}));
    const bots=new Bots({dir:process.argv[1]+'/bots',checks:{home:process.argv[1]}});
    const append=bots.append.bind(bots);bots.append=(id,message)=>{const saved=append(id,message);const fd=fs.openSync(bots.folder(id)+'/chat.jsonl','r');fs.fsyncSync(fd);fs.closeSync(fd);process.exit(23);return saved;};
    const automatic=createAutomaticActionBarrier({operationsDir:process.argv[1]+'/automatic-operations',env:{}});
    const source=fs.readFileSync(${JSON.stringify(new URL('../bridge/server.mjs', import.meta.url).pathname)},'utf8');
    const start=source.indexOf('function sendAutomaticDelivery('),end=source.indexOf('const rooms = new Rooms(',start);
    const context={automatic,bots,...delivery,sendToPane:()=>{throw Error('terminal forbidden')}};
    vm.runInNewContext(source.slice(start,end)+'\\nthis.send=sendAutomaticDelivery',context);
    await context.send(${JSON.stringify(pane)},${JSON.stringify(text)},${JSON.stringify(reference)});`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script, f.root], { encoding: 'utf8' });
  assert.equal(child.status, 23, child.stderr);
  const before = fs.readFileSync(path.join(f.folder, 'chat.jsonl'), 'utf8');
  // TF-224: a routine's automatic send is stored as that routine's row, not as "system".
  const row = JSON.parse(before.trim()); assert.equal(row.origin, reference.kind === 'routine' ? 'routine' : 'system'); assert.match(row.sendId, /^auto-/);
  const exports = await import(moduleUrl);
  const barrier = startup(f.root, exports);
  const settled = barrier.status().deliveries[0];
  assert.equal(settled.state, 'settled'); assert.equal(settled.receipt, `bot-message:${row.id}`);
  const { Bots } = await import('../bridge/bots.mjs');
  const bots = new Bots({ dir: f.botsDir, checks: { home: f.root } });
  bots.drain = () => { throw Error('accepted duplicate must not start work'); };
  const start = server.indexOf('function sendAutomaticDelivery('), end = server.indexOf('const rooms = new Rooms(', start);
  const context = { automatic: barrier, bots, ...exports };
  vm.runInNewContext(server.slice(start, end) + '\nthis.send=sendAutomaticDelivery', context);
  assert.equal((await context.send(pane, text, reference)).repeated, true);
  assert.equal(fs.readFileSync(path.join(f.folder, 'chat.jsonl'), 'utf8'), before);
  assert.equal((await context.send(pane, text + ' changed', reference)).repeated, true);
  assert.equal(fs.readFileSync(path.join(f.folder, 'chat.jsonl'), 'utf8'), before, 'changed text cannot create a second message for the same occurrence');
  assert.equal(barrier.status().deliveries.at(-1).state, 'uncertain', 'changed payload is not an exact receiver acceptance receipt');
});

test('receiver identity is exact, targeted and fail-closed for legacy, held, corrupt or removed chats', async t => {
  const f = fixture(t), { prepareAutomaticBotDelivery, createAutomaticBotDeliveryResolver } = await import(moduleUrl);
  const prepared = prepareAutomaticBotDelivery(pane, text, reference, { id, generationId });
  const resolve = createAutomaticBotDeliveryResolver({ botsDir: f.botsDir });
  const row = { id: 'fixture-message', role: 'operator', origin: 'system', text, sendId: prepared.sendId };
  const pending = { kind: 'delivery', reference: prepared.reference };
  const write = value => fs.writeFileSync(path.join(f.folder, 'chat.jsonl'), JSON.stringify(value) + '\n');
  write(row); assert.equal(resolve(pending), 'bot-message:fixture-message');
  // TF-224: the routine's own row (origin routine) is the receipt too; rows stored before the change (origin system) still count.
  write({ ...row, origin: 'routine', routine: { id: 'fixture-routine' } }); assert.equal(resolve(pending), 'bot-message:fixture-message');
  const room = prepareAutomaticBotDelivery(pane, text, { ...reference, kind: 'room' }, { id, generationId });
  fs.writeFileSync(path.join(f.folder, 'chat.jsonl'), JSON.stringify({ ...row, origin: 'routine', sendId: room.sendId }) + '\n');
  assert.equal(resolve({ kind: 'delivery', reference: room.reference }), null, 'a room send is never receipted by a routine row');
  for (const change of [{ origin: 'owner' }, { role: 'coordination' }, { text: text + ' changed' }, { sendId: 'legacy-send' },
    { deleted: { at: 1 } }, { scopeRequested: true }, { held: true }, { id: null }]) {
    write({ ...row, ...change }); assert.equal(resolve(pending), null, JSON.stringify(change));
  }
  write(row);
  assert.equal(resolve({ kind: 'delivery', reference }), null, 'legacy reference has no exact receiver binding');
  assert.equal(resolve({ kind: 'delivery', reference: { ...prepared.reference, pane_id: 'terminal-fixture' } }), null);
  assert.equal(resolve({ kind: 'delivery', reference: { ...prepared.reference, source_id: 'different' } }), null);
  fs.appendFileSync(path.join(f.folder, 'chat.jsonl'), JSON.stringify(row) + '\n'); assert.equal(resolve(pending), null, 'ambiguous duplicate identity');
  write(row); fs.appendFileSync(path.join(f.folder, 'chat.jsonl'), '{broken'); assert.equal(resolve(pending), null);
  write(row); fs.writeFileSync(path.join(f.folder, 'bot.json'), JSON.stringify({ id, generationId: 'new-generation' }));
  assert.equal(resolve(pending), null, 'restored generation cannot receive an old receipt');
  fs.unlinkSync(path.join(f.folder, 'bot.json')); assert.equal(resolve(pending), null);
  assert.equal(fs.existsSync(path.join(f.folder, 'bot.json')), false);
  assert.equal(prepareAutomaticBotDelivery(pane, text, reference, null), null);
  assert.equal(prepareAutomaticBotDelivery({ id: 'bot:../foreign' }, text, reference, { id, generationId }), null);
  assert.equal(prepareAutomaticBotDelivery(pane, text, reference, { id }), null);
});

test('startup retains legacy and terminal uncertainty, and missing receivers are refused before a send', async t => {
  const f = fixture(t), exports = await import(moduleUrl), operations = path.join(f.root, 'automatic-operations');
  fs.mkdirSync(operations);
  const retained = [
    { version: 1, id: 'legacy-bot', kind: 'delivery', state: 'pending', reference },
    { version: 1, id: 'terminal', kind: 'delivery', state: 'pending', reference: { ...reference, pane_id: 'terminal-fixture' } },
  ];
  for (const row of retained) fs.writeFileSync(path.join(operations, row.id + '.pending.json'), JSON.stringify(row));
  const before = retained.map(row => fs.readFileSync(path.join(operations, row.id + '.pending.json'), 'utf8'));
  const barrier = startup(f.root, exports);
  assert.equal(barrier.status().deliveries.filter(row => row.state === 'uncertain').length, 2);
  assert.deepEqual(retained.map(row => fs.readFileSync(path.join(operations, row.id + '.pending.json'), 'utf8')), before);
  let sends = 0;
  const start = server.indexOf('function sendAutomaticDelivery('), end = server.indexOf('const rooms = new Rooms(', start);
  const context = { automatic: barrier, ...exports, bots: { read: () => null, send: () => { sends++; } } };
  vm.runInNewContext(server.slice(start, end) + '\nthis.send=sendAutomaticDelivery', context);
  assert.equal((await context.send(pane, text, { ...reference, source_id: 'new-occurrence' })).notSent, true);
  assert.equal(sends, 0);
  assert.equal(barrier.status().deliveries.at(-1).state, 'failed-before-effect');
});
