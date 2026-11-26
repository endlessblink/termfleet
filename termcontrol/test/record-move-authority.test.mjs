// Moving a bot's chat changes only where its messages live. Its settings, its generation and what is owed stay exactly as
// they are, through the move, a remove and restore, an undo, and a release undone to a version that cannot read the record.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Bots } from '../bridge/bots.mjs';
import { moveToRecord, moveToFile } from '../bridge/chat-record.mjs';
import { chatStore, onRecord } from '../bridge/chat-store.mjs';
import { returnChatsForOlderRelease } from '../../scripts/tf-release.mjs';

const id = '92e6640f5c55';
function fixture(t) {
  const root = fs.mkdtempSync('/tmp/tc-rma-');
  t.after(async () => { await new Promise((r) => setTimeout(r, 100)); fs.rmSync(root, { recursive: true, force: true }); });
  const bots = new Bots({ dir: path.join(root, 'bots'), bins: { claude: '/bin/false', codex: '/bin/false' }, panesNow: async () => [], run: async () => ({ text: 'x' }) });
  const current = { id, generationId: randomUUID(), name: 'health-coach_dev', provider: 'claude', active: 'claude', cwd: root, watches: [], sessions: {}, job: 'Current job', paused: true,
    coordinationReportStopId: 'current-stop', helperStop: { id: 'current-helper-stop' }, ownerTaskReturn: { claimId: 'claim', helperReturn: { state: 'cancelled' } },
    helperEvents: { result: { state: 'observed', result: 'Still owed' } }, ownerTaskIntake: { state: 'settled' },
    ownerAssignments: { debt: { version: 1, claim: { claimId: 'debt', helperReturn: { state: 'cancelled' } }, report: { state: 'owed' }, dispatch: { state: 'uncertain', effects: [{ phase: 'paste' }] } } } };
  assert.equal(bots.write(current, { create: true }), true);
  bots.append(id, { role: 'operator', text: 'first words' });
  return { root, bots, current };
}
const settingsOf = (folder) => Object.fromEntries(fs.readdirSync(folder).filter((f) => fs.statSync(path.join(folder, f)).isFile() && !/^(chat\.|chat-store|.*\.lock$)/.test(f)).map((f) => [f, fs.readFileSync(path.join(folder, f), 'utf8')]));

test('a move and an undo leave every setting, the generation, Stop, revoked authority and owed results byte for byte as they are', async (t) => {
  const { bots, current } = fixture(t), folder = bots.folder(id), before = settingsOf(folder), read = bots.read(id);
  await moveToRecord(folder, { approved: true });
  assert.deepEqual(settingsOf(folder), before); assert.deepEqual(bots.read(id), read);
  assert.equal(bots.read(id).generationId, current.generationId, 'a move is not a new bot: its own callbacks stay valid');
  for (const stale of [{ ...current, generationId: randomUUID(), job: 'Stale callback' }]) assert.equal(bots.write(stale), false, 'another generation is refused on the record');
  assert.deepEqual(bots.read(id), read);
  moveToFile(folder);
  assert.deepEqual(settingsOf(folder), before); assert.deepEqual(bots.read(id), read);
});

test('a moved bot removed and restored keeps its chat, gets a fresh generation and refuses every callback from before', async (t) => {
  const { bots } = fixture(t), folder = bots.folder(id);
  await moveToRecord(folder, { approved: true });
  bots.append(id, { role: 'event', text: 'on the record' });
  const stale = bots.read(id);
  assert.equal(bots.archive(id).ok, true);
  assert.equal(bots.write(stale), false); assert.equal(fs.existsSync(folder), false, 'a stale write never brings a removed bot back');
  assert.equal(bots.append(id, { role: 'event', text: 'late' }, { generationId: stale.generationId }) || null, null); assert.equal(fs.existsSync(folder), false, 'a stale message neither');
  assert.equal(bots.restore(id).ok, true);
  const current = bots.read(id);
  assert.notEqual(current.generationId, stale.generationId); assert.ok(onRecord(folder));
  assert.ok(bots.messages(id).some((m) => m.text === 'on the record'));
  assert.equal(bots.write(stale), false);
  assert.equal(bots.write({ ...current, generationId: 'fixture-next-generation' }, { previousGeneration: current.generationId }), true);
  moveToFile(folder);
  assert.equal(bots.write(stale), false, 'undo does not re-admit an old generation');
});

test('two commands at once move a chat once, and a move killed half way leaves the old chat as it was', async (t) => {
  const { bots } = fixture(t), folder = bots.folder(id), module = fileURLToPath(new URL('../bridge/chat-record.mjs', import.meta.url));
  for (let i = 0; i < 400; i++) bots.append(id, { role: 'event', text: `line ${i}` });
  const text = chatStore(folder).text();
  const child = spawn(process.execPath, ['--input-type=module', '-e', `import {moveToRecord} from ${JSON.stringify(module)};await moveToRecord(${JSON.stringify(folder)},{approved:true});`], { stdio: 'ignore' });
  for (let i = 0; i < 200 && !fs.existsSync(path.join(folder, 'record/record.sqlite')); i++) await new Promise((r) => setTimeout(r, 20));
  if (!onRecord(folder)) {
    await assert.rejects(moveToRecord(folder, { approved: true }), /being moved by another command/);
    assert.throws(() => moveToFile(folder), /being moved by another command/);
  }
  child.kill('SIGKILL'); await once(child, 'close');
  if (!onRecord(folder)) assert.equal(fs.readFileSync(path.join(folder, 'chat.jsonl'), 'utf8'), text, 'the half copy is not a store');
  assert.equal(chatStore(folder).text(), text);
  bots.append(id, { role: 'event', text: 'said after the killed move' });
  await moveToRecord(folder, { approved: true });
  assert.ok(chatStore(folder).text().startsWith(text) && chatStore(folder).text().includes('said after the killed move'));
  assert.deepEqual(await moveToRecord(folder, { approved: true }), { ok: true, already: true });
  assert.equal(fs.existsSync(path.join(folder, 'chat-store.moving')), false);
});

test('a move killed after its record service started leaves no record service behind, so the next move never races it', async (t) => {
  const { bots } = fixture(t), folder = bots.folder(id), module = fileURLToPath(new URL('../bridge/chat-record.mjs', import.meta.url));
  for (let i = 0; i < 2000; i++) bots.append(id, { role: 'event', text: `line ${i}` });
  const lock = path.join(folder, 'record', 'writer.lock'), free = () => spawnSync('flock', ['--nonblock', lock, 'true']).status === 0;
  const child = spawn(process.execPath, ['--input-type=module', '-e', `import {moveToRecord} from ${JSON.stringify(module)};await moveToRecord(${JSON.stringify(folder)},{approved:true});`], { stdio: 'ignore' });
  for (let i = 0; i < 400 && !(fs.existsSync(lock) && !free()); i++) await new Promise((r) => setTimeout(r, 10)); // its writer is running
  if (onRecord(folder)) return t.skip('the move finished before it could be killed');
  assert.equal(free(), false, 'the killed move had started its record service');
  child.kill('SIGKILL'); await once(child, 'close');
  let gone = false; for (let i = 0; i < 60 && !(gone = free()); i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(gone, true, 'the record service of a killed move ends with it (within 3 s)');
  await moveToRecord(folder, { approved: true });
  assert.ok(chatStore(folder).text().includes('line 1999'));
});

test('going back to a release that cannot read the record first puts every moved chat back; if it cannot, nothing is switched', async (t) => {
  const { root, bots } = fixture(t), folder = bots.folder(id), older = path.join(root, 'older'), newer = path.join(root, 'newer');
  fs.mkdirSync(path.join(older, 'termcontrol/bridge'), { recursive: true }); fs.mkdirSync(path.join(newer, 'termcontrol/bridge'), { recursive: true }); fs.writeFileSync(path.join(newer, 'termcontrol/bridge/chat-store.mjs'), '');
  await moveToRecord(folder, { approved: true });
  bots.append(id, { role: 'event', text: 'said on the record' });
  const text = chatStore(folder).text(), botsDir = bots.dir;
  assert.equal(returnChatsForOlderRelease(newer, { botsDir }), 0); assert.ok(onRecord(folder), 'a release that knows the record needs nothing');
  fs.renameSync(path.join(folder, 'record'), path.join(folder, 'record-away'));
  assert.throws(() => returnChatsForOlderRelease(older, { botsDir }), /Nothing was switched/); assert.ok(onRecord(folder));
  fs.rmSync(path.join(folder, 'record'), { recursive: true, force: true }); fs.renameSync(path.join(folder, 'record-away'), path.join(folder, 'record'));
  assert.equal(returnChatsForOlderRelease(older, { botsDir }), 1);
  assert.equal(fs.readFileSync(path.join(folder, 'chat.jsonl'), 'utf8'), text); assert.equal(onRecord(folder), false);
  assert.equal(returnChatsForOlderRelease(older, { botsDir }), 0, 'nothing left to return');
});
