import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chatStore, onRecord, parseLines } from '../bridge/chat-store.mjs';
import { moveToRecord, moveToFile, RecordKeeper } from '../bridge/chat-record.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn) { for (let i = 0; i < 400; i++) { const v = await fn(); if (v) return v; await wait(25); } throw new Error(`Timed out: ${what}`); }
function fixture(t, rows = [{ id: 'a1', at: 1, role: 'operator', text: 'שלום  old words' }, { id: 'b1', at: 2, role: 'bot', text: 'old answer', question: { z: 1, a: 2 } }, { id: 'c1', at: 3, role: 'activity', text: 'a step' }]) {
  const folder = fs.mkdtempSync('/tmp/tc-cs-');
  fs.writeFileSync(path.join(folder, 'chat.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const keepers = [];
  t.after(async () => { for (const k of keepers) k.close(); await wait(60); fs.rmSync(folder, { recursive: true, force: true }); });
  return { folder, keeper: () => { const k = new RecordKeeper({ retryMs: 50 }); keepers.push(k); k.keep(folder); return k; }, file: path.join(folder, 'chat.jsonl') };
}
const inbox = (folder) => fs.readdirSync(path.join(folder, 'record/inbox')).filter((n) => n.endsWith('.json'));

test('a chat moves to the record line for line, and the old file is no longer used', async (t) => {
  const f = fixture(t), before = fs.readFileSync(f.file, 'utf8');
  await assert.rejects(moveToRecord(f.folder), /not approved/); assert.equal(onRecord(f.folder), false);
  const moved = await moveToRecord(f.folder, { approved: true });
  assert.deepEqual([moved.ok, moved.lines], [true, 3]); assert.equal(onRecord(f.folder), true);
  assert.equal(chatStore(f.folder).text(), before, 'byte for byte');
  assert.equal(fs.existsSync(f.file), false); assert.equal(fs.readFileSync(path.join(f.folder, 'chat.before-record.jsonl'), 'utf8'), before);
});

test('a save is on disk and readable at once, with no writer running, and lands exactly once when it is back', async (t) => {
  const f = fixture(t); await moveToRecord(f.folder, { approved: true }); await wait(150);
  const store = chatStore(f.folder), rows = [{ id: 'm1', at: 10, role: 'operator', text: 'during the outage' }, { id: 'm2', at: 11, role: 'activity', text: 'step' }, { id: 'm3', at: 12, role: 'bot', text: 'reply', answered: 11 }];
  for (const row of rows) store.append(row);
  assert.ok(inbox(f.folder).length >= 3, 'nothing is there to take them');
  assert.deepEqual(parseLines(store.text()).slice(-3), rows, 'in the order said');
  f.keeper(); await until('writer took them', () => !inbox(f.folder).length);
  assert.deepEqual(parseLines(store.text()).slice(-3), rows);
  assert.equal(parseLines(store.text()).filter((r) => r.id === 'm1').length, 1);
  assert.equal(store.lines.openOwner().size, 0, 'his message is settled in the record by the reply');
  assert.equal(store.lines.refused.length, 0);
});

test('what stands open in the record follows what the engine did, and a message said mid-turn stays open', async (t) => {
  const f = fixture(t); await moveToRecord(f.folder, { approved: true }); f.keeper();
  const store = chatStore(f.folder), states = () => [...store.lines.openOwner().values()].map((o) => `${JSON.parse(o.line).id}:${o.state}`);
  store.append({ id: 'm1', at: 100, role: 'operator', text: 'first' }); assert.deepEqual(states(), ['m1:waiting']);
  store.append({ id: 's1', at: 101, role: 'activity', text: 'Reading files' }); assert.deepEqual(states(), ['m1:working']);
  store.append({ id: 'm2', at: 150, role: 'operator', text: 'second, mid-turn' });
  store.append({ id: 'r1', at: 160, role: 'bot', text: 'answer to the first', answered: 120 });
  assert.deepEqual(states(), ['m2:waiting']);
  await until('settled', () => !inbox(f.folder).length); assert.deepEqual(states(), ['m2:waiting']); assert.equal(store.lines.refused.length, 0);
});

test('a changed row is shown changed, its first version stays in the record, and unknown rows are refused', async (t) => {
  const f = fixture(t); await moveToRecord(f.folder, { approved: true }); f.keeper();
  const store = chatStore(f.folder);
  assert.equal(store.replace('c1', (r) => ({ ...r, settled: true })), true); assert.equal(store.replace('nope', (r) => r), false);
  assert.equal(parseLines(store.text()).find((r) => r.id === 'c1').settled, true);
  await until('stored', () => !inbox(f.folder).length);
  assert.equal(parseLines(store.text()).find((r) => r.id === 'c1').settled, true); assert.equal(parseLines(store.text()).length, 3);
});

test('two processes writing at once keep every line once', async (t) => {
  const f = fixture(t); await moveToRecord(f.folder, { approved: true }); f.keeper();
  const script = path.join(f.folder, 'w.mjs');
  fs.writeFileSync(script, `import { chatStore } from ${JSON.stringify(new URL('../bridge/chat-store.mjs', import.meta.url).href)};import { withFileMutationLock } from ${JSON.stringify(new URL('../../scripts/lib/helper-history.mjs', import.meta.url).href)};
const s=chatStore(process.argv[2]);for(let i=0;i<20;i++)withFileMutationLock(s.lock,()=>s.append({id:process.argv[3]+i,at:Date.now(),role:i%2?'activity':'operator',text:'x'}),{waitForWriter:true});`);
  const done = await Promise.all(['p', 'q'].map((p) => new Promise((r) => spawn(process.execPath, [script, f.folder, p], { stdio: 'inherit' }).once('close', r))));
  assert.deepEqual(done, [0, 0]);
  await until('all stored', () => !inbox(f.folder).length);
  const ids = parseLines(chatStore(f.folder).text()).map((r) => r.id);
  assert.equal(ids.length, 43); assert.equal(new Set(ids).size, 43); assert.equal(chatStore(f.folder).lines.refused.length, 0);
});

test('a busy chat against a busy writer: every message settles, nothing is refused, whatever moves between inbox and record meanwhile', async (t) => {
  const f = fixture(t); await moveToRecord(f.folder, { approved: true }); f.keeper();
  const store = chatStore(f.folder);
  for (let i = 0; i < 60; i++) {
    store.append({ id: `m${i}`, at: 1000 + i * 10, role: 'operator', text: `message ${i}` });
    if (i % 3 === 0) await wait(i % 17);
    store.append({ id: `s${i}`, at: 1001 + i * 10, role: 'activity', text: 'step' });
    if (i % 2) await wait(i % 23);
    store.append({ id: `r${i}`, at: 1002 + i * 10, role: 'bot', text: `reply ${i}`, answered: 1001 + i * 10 });
  }
  await until('all stored', () => !inbox(f.folder).length);
  const rejected = store.lines.open().prepare("SELECT error FROM inbox WHERE status='rejected'").all();
  assert.deepEqual(rejected, []); assert.deepEqual(fs.readdirSync(path.join(f.folder, 'record/inbox')), []);
  assert.equal(store.lines.openOwner().size, 0); assert.equal(parseLines(store.text()).length, 183);
});

test('a killed writer comes back and takes what waited, once', async (t) => {
  const f = fixture(t); await moveToRecord(f.folder, { approved: true }); const k = f.keeper();
  const store = chatStore(f.folder); store.append({ id: 'm1', at: 1, role: 'operator', text: 'one' }); await until('taken', () => !inbox(f.folder).length);
  k.cores.get(f.folder).child.kill('SIGKILL');
  for (let i = 0; i < 5; i++) store.append({ id: `k${i}`, at: 2 + i, role: 'event', text: 'while down' });
  await until('taken again', () => !inbox(f.folder).length);
  assert.deepEqual(parseLines(store.text()).slice(-6).map((r) => r.id), ['m1', 'k0', 'k1', 'k2', 'k3', 'k4']);
});

test('undo writes everything said on the record back into the old chat, and a second move works', async (t) => {
  const f = fixture(t); await moveToRecord(f.folder, { approved: true }); const k = f.keeper();
  const store = chatStore(f.folder); store.append({ id: 'm1', at: 9, role: 'operator', text: 'said on the record' });
  const text = store.text(), back = moveToFile(f.folder);
  assert.deepEqual([back.ok, back.lines, back.saidOnRecord], [true, 4, 1]);
  assert.equal(fs.readFileSync(f.file, 'utf8'), text); assert.equal(onRecord(f.folder), false); assert.equal(chatStore(f.folder).text(), text);
  k.close(); await wait(200);
  assert.equal((await moveToRecord(f.folder, { approved: true })).lines, 4); assert.equal(chatStore(f.folder).text(), text);
});

const filesWith = (dir, word) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).filter((f) => fs.readFileSync(f).includes(Buffer.from(word)));

test('delete means delete: his words leave the record, its log, its saved envelope, the waiting inbox and the old copy; the marker stays', async (t) => {
  const f = fixture(t, [{ id: 'a1', at: 1, role: 'operator', text: 'OLDSECRET סודי' }, { id: 'b1', at: 2, role: 'bot', text: 'kept answer' }]);
  await moveToRecord(f.folder, { approved: true }); f.keeper();
  const store = chatStore(f.folder), gone = (id) => ({ id, at: 1, role: 'operator', deleted: { at: 9, cancelled: false } });
  store.append({ id: 'm1', at: 10, role: 'operator', text: 'NEWSECRET written on the record '.repeat(400) });
  await until('stored', () => !inbox(f.folder).length);
  assert.ok(filesWith(f.folder, 'NEWSECRET').length && filesWith(f.folder, 'OLDSECRET').length, 'the words are really there first');
  const held = chatStore(f.folder).lines.open().prepare('SELECT id FROM entries').iterate(); held.next(); // a reader in the middle of a read
  assert.equal(store.erase('a1', gone('a1')), true); assert.equal(store.erase('m1', gone('m1')), true); assert.equal(store.erase('nope', gone('nope')), false);
  assert.equal(store.text().includes('SECRET'), false, 'gone from the chat at once');
  held.return?.();
  await until('erased', () => !inbox(f.folder).length && !filesWith(f.folder, 'OLDSECRET').length && !filesWith(f.folder, 'NEWSECRET').length && !filesWith(f.folder, 'סודי').length);
  assert.deepEqual(parseLines(store.text()).map((r) => [r.id, Boolean(r.deleted)]), [['a1', true], ['b1', false], ['m1', true]]);
  assert.equal(store.lines.openOwner().size, 0, 'a deleted message waits for nobody');
  assert.equal(store.lines.refused.length, 0);
  moveToFile(f.folder); await wait(150);
  assert.deepEqual(filesWith(f.folder, 'SECRET'), []); assert.deepEqual(fs.readdirSync(f.folder).filter((n) => /record/.test(n) && !/lock/.test(n)), []);
});

test('said and deleted while no writer runs: the words are gone once it is back', async (t) => {
  const f = fixture(t); await moveToRecord(f.folder, { approved: true }); await wait(200);
  const store = chatStore(f.folder);
  store.append({ id: 'm1', at: 10, role: 'operator', text: 'DOWNSECRET' }); store.erase('m1', { id: 'm1', at: 10, role: 'operator', deleted: { at: 11, cancelled: true } });
  assert.equal(store.text().includes('DOWNSECRET'), false); f.keeper();
  await until('erased', () => !inbox(f.folder).length && !filesWith(f.folder, 'DOWNSECRET').length);
  assert.equal(store.lines.refused.length, 0);
});

test('nobody else can erase, and nothing else about an entry can change', async (t) => {
  const f = fixture(t); await moveToRecord(f.folder, { approved: true }); f.keeper();
  const store = chatStore(f.folder), order = () => store.lines.lastOrder() + 1, marker = JSON.stringify({ id: 'a1', at: 1, role: 'operator', deleted: { at: 1 } });
  store.submit(store.bot, order(), 'erase', { rowId: 'a1', line: marker, order: order() });
  store.submit(store.owner, order(), 'erase', { rowId: 'b1', line: JSON.stringify({ id: 'b1', at: 1, role: 'operator', deleted: { at: 1 } }), order: order() });
  store.submit(store.owner, order(), 'erase', { rowId: 'a1', line: JSON.stringify({ id: 'a1', at: 1, role: 'operator', text: 'rewritten', deleted: { at: 1 } }), order: order() });
  await until('looked at', () => !inbox(f.folder).length);
  const errors = store.lines.open().prepare("SELECT error FROM inbox WHERE status='rejected' ORDER BY rowid").all().map((r) => r.error);
  assert.deepEqual(errors, ['owner erase required', 'only his own words can be erased', 'erase needs the deleted marker of that message']);
  assert.ok(fs.readFileSync(path.join(f.folder, 'chat.before-record.jsonl'), 'utf8').includes('old words'));
  assert.ok(store.text().includes('old words') && store.text().includes('old answer'), 'a refused erase hides nothing');
  const { DatabaseSync } = await import('node:sqlite'); const db = new DatabaseSync(path.join(f.folder, 'record/record.sqlite'));
  assert.throws(() => db.exec("UPDATE entries SET payload='{}'"), /append-only/); assert.throws(() => db.exec('DELETE FROM erasures') || db.exec("UPDATE entries SET created='x'"), /append-only/);
  db.close();
});

test('an unreadable store choice is refused, never quietly the old file', (t) => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.folder, 'chat-store.json'), '{"version":1'); assert.throws(() => chatStore(f.folder));
  fs.writeFileSync(path.join(f.folder, 'chat-store.json'), '{"version":1,"store":"somewhere"}'); assert.throws(() => chatStore(f.folder), /not readable/);
});

test('nobody but the owner source can store his words', async (t) => {
  const f = fixture(t); await moveToRecord(f.folder, { approved: true }); f.keeper();
  const store = chatStore(f.folder), order = store.lines.lastOrder() + 1;
  store.submit(store.bot, order, 'message', { line: JSON.stringify({ id: 'x', at: 1, role: 'operator', text: 'forged' }), order });
  await until('looked at', () => !inbox(f.folder).length);
  assert.equal(store.lines.openOwner().size, 0); store.text(); assert.equal(store.lines.refused.length, 1);
  assert.throws(() => store.strictText(), /unavailable/, 'nothing is decided on a history with a refused line');
});

test('a message kept for Retry is not failed: the answer to the retry closes it; a real failure still ends it', async (t) => {
  const f = fixture(t); await moveToRecord(f.folder, { approved: true }); f.keeper();
  const store = chatStore(f.folder), state = async (id) => { await until('settled', () => !inbox(f.folder).length); return store.lines.open().prepare("SELECT e.payload,s.state FROM states s JOIN entries e ON e.id=s.entry WHERE e.kind='owner-message'").all().find((r) => JSON.parse(JSON.parse(r.payload).line).id === id)?.state; };
  store.append({ id: 'routine', at: 100, role: 'operator', origin: 'system', text: 'Animation reminder' });
  store.append({ id: 'n1', at: 101, role: 'needs-you', text: 'The terminal service is not running. Open it, then tap Retry.', kept: true });
  assert.equal(await state('routine'), 'waiting');
  store.append({ id: 'r1', at: 200, role: 'bot', text: 'Done.', answered: 150 });
  assert.equal(await state('routine'), 'closed');
  store.append({ id: 'm2', at: 300, role: 'operator', text: 'again' }); store.append({ id: 'e2', at: 301, role: 'error', text: 'failed', answered: 300 });
  assert.equal(await state('m2'), 'failed');
  assert.equal(store.lines.refused.length, 0);
});
