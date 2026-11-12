// S2.24: the store module itself (bot-stores.mjs): whole snapshots for readers, the door for outside commands, and the
// fold back into one file that an undo to an older release needs. The behaviour proof is bot-state-stores.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Bots } from '../bridge/bots.mjs';
import { BOT_STORES, COMMIT_FILE, botWriteLock, readBotState, writeBotState, updateBotState, foldBotState, wholeBotJson } from '../bridge/bot-stores.mjs';
import { withFileMutationLock } from '../../scripts/lib/helper-history.mjs';
import { WORK_ORDER_STORE } from '../bridge/work-order.mjs';
import { readBotJson } from '../bridge/provider-state.mjs';
import { readBotCallerState } from '../../scripts/lib/bot-caller.mjs';
import { foldForOlderRelease } from '../../scripts/tf-release.mjs';
import { workspace, capture } from '../core/import/snapshot.mjs';
import { sourceItems } from '../core/import/index.mjs';

const storesModule = fileURLToPath(new URL('../bridge/bot-stores.mjs', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tc-stores-mod-'));
const folderOf = () => { const root = tmp(), folder = path.join(root, 'abcdefabcdef'); fs.mkdirSync(folder); return folder; };
const event = (n) => ({ state: 'observed', at: n, text: `helper ${n} finished`, identity: { kind: 'completion' } });
const files = (folder) => fs.readdirSync(folder).sort();

test('each store has one file and the Work Order store is named by the Work Order module', () => {
  assert.deepEqual(BOT_STORES.map((s) => s.file), ['work-order.json', 'queue.json', 'helper-events.json']);
  assert.equal(BOT_STORES.some((s) => s.fields.includes('inflight')), false, 'the desktop app reads the reply in progress from bot.json');
  assert.equal(BOT_STORES[0], WORK_ORDER_STORE);
  const fields = BOT_STORES.flatMap((s) => s.fields);
  assert.equal(new Set(fields).size, fields.length, 'no field has two homes');
});

test('only the files whose content changed are written, and a bot with nothing in a store gets no file for it', () => {
  const folder = folderOf();
  writeBotState(folder, { id: 'abcdefabcdef', name: 'Quill' });
  assert.deepEqual(files(folder), ['bot.json']);
  writeBotState(folder, { id: 'abcdefabcdef', name: 'Quill', helperEvents: { e1: event(1) }, queued: ['waits'] });
  assert.deepEqual(files(folder), ['bot.json', 'helper-events.json', 'queue.json']);
  const helperBefore = fs.statSync(path.join(folder, 'helper-events.json')).ino;
  writeBotState(folder, { ...readBotState(folder), queued: ['waits', 'second'] });
  assert.equal(fs.statSync(path.join(folder, 'helper-events.json')).ino, helperBefore, 'the helper events were not rewritten');
  assert.deepEqual(readBotState(folder), { id: 'abcdefabcdef', name: 'Quill', helperEvents: { e1: event(1) }, queued: ['waits', 'second'] });
  // emptied, not forgotten: the file stays and says so
  const emptied = readBotState(folder); delete emptied.queued;
  writeBotState(folder, emptied);
  assert.equal('queued' in readBotState(folder), false);
  assert.equal(fs.existsSync(path.join(folder, COMMIT_FILE)), false);
});

test('a reader that catches a save in progress reads again and gets one whole snapshot', () => {
  const folder = folderOf();
  writeBotState(folder, { id: 'abcdefabcdef', name: 'Quill', queued: ['one'] });
  const oldSettings = fs.readFileSync(path.join(folder, 'bot.json'), 'utf8');
  writeBotState(folder, { id: 'abcdefabcdef', name: 'Renamed', queued: ['one', 'two'] });
  const newSettings = fs.readFileSync(path.join(folder, 'bot.json'), 'utf8');
  // The reader's first look gets the settings from before the save and the waiting messages from after it.
  let looks = 0;
  const read = (name) => { try { return name === 'bot.json' && looks++ === 0 ? oldSettings : fs.readFileSync(path.join(folder, name), 'utf8'); } catch { return null; } };
  const seen = readBotState(folder, { read, strict: true });
  assert.ok(looks > 1, 'it looked again');
  assert.equal(seen.name, 'Renamed');
  assert.deepEqual(seen.queued, ['one', 'two']);
  assert.equal(JSON.parse(newSettings).name, 'Renamed');
});

test('settings put back from an older copy: the newer stores stand, and a strict reader refuses to act on it', () => {
  const folder = folderOf();
  writeBotState(folder, { id: 'abcdefabcdef', name: 'Quill' });
  const older = fs.readFileSync(path.join(folder, 'bot.json'), 'utf8');
  writeBotState(folder, { id: 'abcdefabcdef', name: 'Quill', helperEvents: { e1: event(1) } });
  fs.writeFileSync(path.join(folder, 'bot.json'), older);
  assert.deepEqual(readBotState(folder).helperEvents, { e1: event(1) });
  assert.throws(() => readBotState(folder, { strict: true }), /one snapshot/);
  assert.throws(() => readBotCallerState(folder), /one snapshot/);
  writeBotState(folder, readBotState(folder)); // the next save puts the files in step again
  assert.deepEqual(readBotState(folder, { strict: true }).helperEvents, { e1: event(1) });
  assert.deepEqual(readBotCallerState(folder).helperEvents, { e1: event(1) });
  assert.deepEqual(readBotJson(folder).helperEvents, { e1: event(1) });
});

test('an outside command saves through the same lock and never erases what the bridge saved meanwhile', async () => {
  const dir = tmp(), bots = new Bots({ dir, run: async () => ({ text: 'ok' }), fill: () => null });
  const { bot } = bots.create({ name: 'Quill', cwd: dir });
  const folder = path.join(dir, bot.id);
  const script = `import { updateBotState } from ${JSON.stringify(storesModule)};
    for (let i = 0; i < 12; i++) updateBotState(${JSON.stringify(folder)}, (bot) => { bot.watches = [...(bot.watches || []), { path: '/w/' + process.argv[2] + '/' + i, head: null }].slice(-20); });`;
  const children = [1, 2].map((n) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, String(n)], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; child.stderr.on('data', (d) => { err += d; });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`outside writer failed: ${err}`))));
  }));
  for (let n = 0; n < 25; n++) {
    // This test proves serialized preservation, not nonblocking admission under
    // arbitrary scheduler load. Bots.write may legitimately refuse a busy lock.
    withFileMutationLock(botWriteLock(folder), () => {
      const now = bots.read(bot.id);
      assert.equal(bots.write({ ...now, helperEvents: { ...now.helperEvents, [`e${n}`]: event(n) }, queued: [...(now.queued || []), `message ${n}`] }), true);
    }, { waitForWriter: true });
    await new Promise((r) => setTimeout(r, 2));
  }
  await Promise.all(children);
  const after = readBotState(folder, { strict: true });
  assert.equal(Object.keys(after.helperEvents).length, 25, 'every helper event is still there');
  assert.equal(after.queued.length, 25, 'every waiting message is still there');
  assert.equal(after.watches.length, 20, 'outside writers retain their bounded watch history');
  assert.equal(fs.existsSync(path.join(folder, COMMIT_FILE)), false);
});

test('a bridge write refuses a held outside lock without changing saved state', async t => {
  const dir=tmp();t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const bots=new Bots({dir,run:async()=>({}),fill:()=>null});
  const {bot}=bots.create({name:'Contended writer',cwd:dir});
  const folder=path.join(dir,bot.id),release=path.join(dir,'release');
  const module=new URL('../../scripts/lib/helper-history.mjs',import.meta.url).href;
  const script=`import fs from 'node:fs';import {withFileMutationLock} from ${JSON.stringify(module)};
    withFileMutationLock(${JSON.stringify(botWriteLock(folder))},()=>{
      process.stdout.write('locked\\n');const until=Date.now()+5000;
      while(!fs.existsSync(${JSON.stringify(release)})&&Date.now()<until)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);
    });`;
  const child=spawn(process.execPath,['--input-type=module','-e',script],{stdio:['ignore','pipe','pipe']});
  const exited=once(child,'exit');
  try {
    await Promise.race([once(child.stdout,'data'),exited.then(()=>assert.fail('holder exited before acquiring lock'))]);
    const before=readBotState(folder,{strict:true});
    assert.equal(bots.write({...bots.read(bot.id),queued:['must not be saved']}),false);
    assert.deepEqual(readBotState(folder,{strict:true}),before);
    assert.equal(fs.existsSync(path.join(folder,COMMIT_FILE)),false);
  } finally {
    fs.writeFileSync(release,'release');
    assert.equal((await exited)[0],0);
  }
});

test('an undo to a release from before the stores puts everything back into one bot.json first', () => {
  const dir = tmp(), bots = new Bots({ dir, run: async () => ({ text: 'ok' }), fill: () => null });
  const { bot } = bots.create({ name: 'Quill', cwd: dir });
  const folder = path.join(dir, bot.id);
  const full = { ...bots.read(bot.id), helperEvents: { e1: event(1) }, queued: ['waits'], workOrder: { words: 'do it', checks: [] } };
  assert.equal(bots.write(full), true);
  const whole = bots.read(bot.id);
  const newer = tmp(), older = tmp();
  fs.mkdirSync(path.join(newer, 'termcontrol/bridge'), { recursive: true });
  fs.writeFileSync(path.join(newer, 'termcontrol/bridge/bot-stores.mjs'), '');
  let stopped = 0;
  assert.equal(foldForOlderRelease(newer, { botsDir: dir, stop: () => { stopped++; } }), 0);
  assert.equal(stopped, 0, 'a release that knows the stores needs nothing');
  assert.equal(foldForOlderRelease(older, { botsDir: dir, stop: () => { stopped++; } }), 1);
  assert.equal(stopped, 1, 'the service is stopped before the files change');
  for (const store of BOT_STORES) assert.equal(fs.existsSync(path.join(folder, store.file)), false, `${store.file} is folded back`);
  const oldFormat = JSON.parse(fs.readFileSync(path.join(folder, 'bot.json'), 'utf8')); // exactly what the older release reads
  assert.deepEqual(oldFormat.helperEvents, { e1: event(1) });
  assert.deepEqual(oldFormat.queued, ['waits']);
  assert.deepEqual(oldFormat.workOrder, { words: 'do it', checks: [] });
  assert.equal('storeRevs' in oldFormat, false);
  assert.deepEqual(bots.read(bot.id), whole, 'and this version still reads it whole');
  assert.equal(foldBotState(folder), false, 'folding twice changes nothing');
});

test('the chat import snapshot still gets every helper event and waiting message of a bot whose state is split', (t) => {
  const dir = tmp(), bots = new Bots({ dir, run: async () => ({ text: 'ok' }), fill: () => null });
  const { bot } = bots.create({ name: 'Quill', cwd: dir });
  const folder = path.join(dir, bot.id);
  const oldFormat = fs.readFileSync(path.join(folder, 'bot.json'));
  fs.writeFileSync(path.join(folder, 'bot.json'), JSON.stringify({ id: bot.id, name: 'Quill' }));
  assert.deepEqual(wholeBotJson(folder), Buffer.from(JSON.stringify({ id: bot.id, name: 'Quill' })), 'an old single file is copied byte for byte');
  fs.writeFileSync(path.join(folder, 'bot.json'), oldFormat);
  assert.equal(bots.write({ ...bots.read(bot.id), helperEvents: { h1: event(1), h2: event(2) }, queued: ['waits one', 'waits two'] }), true);
  bots.append(bot.id, { role: 'operator', text: 'hello' });
  const ledgerFile = path.join(dir, 'ledger.jsonl'); fs.writeFileSync(ledgerFile, '');
  const directory = workspace(); t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const backup = capture({ directory, botDirectory: folder, ledgerFile, ownerWordsFile: path.join(dir, 'no-owner-words.jsonl') });
  const { items } = sourceItems(backup, bot.id);
  assert.deepEqual(items.filter((i) => i.store === 'helpers').map((i) => i.locator), ['bot.json:/helperEvents/h1', 'bot.json:/helperEvents/h2']);
  assert.deepEqual(items.filter((i) => i.store === 'queued').map((i) => i.original), ['waits one', 'waits two']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(backup, 'bot.json'), 'utf8')), readBotState(folder), 'the kept copy is the whole bot in one file');
});

test('the bridge waits out an outside command that holds the lock briefly, and still fails closed on a long holder', async () => {
  const dir = tmp(), bots = new Bots({ dir, run: async () => ({ text: 'ok' }), fill: () => null });
  const { bot } = bots.create({ name: 'Quill', cwd: dir });
  const lock = path.join(dir, `${bot.id}.bot-write.mutation.lock`);
  const hold = (seconds) => { const child = spawn('/usr/bin/flock', [lock, 'sleep', String(seconds)], { stdio: 'ignore' }); return new Promise((resolve) => child.on('exit', resolve)); };
  const brief = hold(0.03); await new Promise((r) => setTimeout(r, 15));
  assert.equal(bots.write({ ...bots.read(bot.id), job: 'saved after a brief hold' }), true);
  await brief;
  const long = hold(0.6); await new Promise((r) => setTimeout(r, 60));
  assert.equal(bots.write({ ...bots.read(bot.id), job: 'must not be saved' }), false);
  await long;
  assert.equal(bots.read(bot.id).job, 'saved after a brief hold');
});
