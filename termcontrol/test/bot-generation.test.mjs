import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { Bots, brainEnv } = await import(process.env.TC_TEST_SOURCE_ROOT
  ? pathToFileURL(path.join(process.env.TC_TEST_SOURCE_ROOT, 'termcontrol/bridge/bots.mjs')).href
  : new URL('../bridge/bots.mjs', import.meta.url).href);
import { issueBotCaller, resolveBotCaller } from '../../scripts/lib/bot-caller.mjs';

// Legacy records predate host generation creation. Seed their exact on-disk
// representation rather than asking an ordinary lifecycle update to create one.
function seedLegacyRecord(bots, bot) {
  fs.mkdirSync(bots.folder(bot.id), { recursive: true });
  fs.writeFileSync(path.join(bots.folder(bot.id), 'bot.json'), JSON.stringify(bot));
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-generation-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bots = new Bots({ dir: path.join(root, 'bots') }), id = 'aaaaaaaaaaaa';
  bots.summary = id => bots.read(id);
  bots.drain = () => {};
  bots.captureRequirements = () => [];
  bots.ownerWordsBase = path.join(root, 'owner-words');
  bots.reqDir = () => path.join(root, 'requirements');
  const original = { id, generationId: null, name: 'Legacy', provider: 'claude', active: 'codex', cwd: root,
    sessions: { codex: 'saved-codex-session', claude: { id: 'saved-claude-session', started: false } }, rules: 'preserve', createdAt: 42 };
  seedLegacyRecord(bots, original);
  assert.deepEqual(bots.read(id), original, 'fixture must retain the legacy null generation');
  bots.append(id, { id: 'original-owner', role: 'operator', text: 'Existing authorized work' });
  const expected = { generationId: null, ownerMessageId: 'original-owner', provider: 'codex' };
  return { root, bots, id, original, expected };
}

test('supported empty update durably initializes exactly one host generation and preserves state across reopen', t => {
  const f = fixture(t), chat = f.bots.messages(f.id);
  const other = { ...f.original, id: 'bbbbbbbbbbbb' }; seedLegacyRecord(f.bots, other);
  const result = f.bots.update(f.id, { expected: f.expected });
  assert.equal(result.ok, true);
  const saved = f.bots.read(f.id);
  assert.match(saved.generationId, /^[0-9a-f]{8}-[0-9a-f-]{27}$/);
  assert.deepEqual(saved, { ...f.original, generationId: saved.generationId, ownerAuthorityRevision: 0 });
  assert.deepEqual(f.bots.messages(f.id), chat);
  assert.deepEqual(f.bots.read(other.id), other);
  assert.deepEqual(new Bots({ dir: f.bots.dir }).read(f.id), saved);
  f.bots.update(f.id, {});
  assert.equal(f.bots.read(f.id).generationId, saved.generationId);
});

for (const reason of ['missing-cas', 'owner', 'provider', 'running', 'inflight', 'retry', 'providerSwitch', 'failedProviderSwitch', 'blocked', 'queued', 'memoryQueue', 'closing', 'malformed']) {
  test(`legacy identity migration refuses ${reason} without changing state`, t => {
    const f = fixture(t); let expected = { ...f.expected };
    if (reason === 'missing-cas') expected = undefined;
    else if (reason === 'owner') expected.ownerMessageId = 'foreign-owner';
    else if (reason === 'provider') expected.provider = 'claude';
    else if (reason === 'running') f.bots.running.set(f.id, {});
    else if (reason === 'memoryQueue') f.bots.queues.set(f.id, ['other work']);
    else if (reason === 'closing') f.bots.closing = true;
    else { const changed = f.bots.read(f.id); changed[reason === 'malformed' ? 'generationId' : reason] = reason === 'malformed' ? '' : reason === 'queued' ? ['other work'] : {};
      if (reason === 'malformed') seedLegacyRecord(f.bots, changed); else f.bots.write(changed); }
    const before = f.bots.read(f.id);
    const result = f.bots.update(f.id, { expected });
    assert.equal(result.ok, undefined);
    assert.equal(result.code, 'legacy-generation-refused');
    assert.deepEqual(f.bots.read(f.id), before);
  });
}

for (const mode of ['throw', 'lost-write', 'false-return']) test(`migration never acknowledges ${mode}`, t => {
  const f = fixture(t);
  f.bots.writeHelperState = () => { if (mode === 'throw') throw Error('fixture storage unavailable'); if (mode === 'false-return') return false; };
  const result = f.bots.update(f.id, { expected: f.expected });
  assert.equal(result.code, 'legacy-generation-refused');
  assert.equal(result.ok, undefined);
  assert.deepEqual(f.bots.read(f.id), f.original);
});

for (const mode of ['generation-drift', 'removed']) test(`legacy migration cannot overwrite ${mode} during durable admission`, t => {
  const f = fixture(t), persist = f.bots.writeHelperState.bind(f.bots);
  const replacement = { ...f.original, generationId: 'different-current-generation' };
  f.bots.writeHelperState = (bot, options) => {
    if (mode === 'removed') {
      // Model another process having already archived the fixture. Calling
      // archive here would recursively re-enter this intercepted writer via Stop.
      const shelf = path.join(f.bots.dir, 'archived'); fs.mkdirSync(shelf);
      fs.renameSync(f.bots.folder(f.id), path.join(shelf, f.id));
    }
    else seedLegacyRecord(f.bots, replacement);
    return persist(bot, options);
  };
  const result = f.bots.update(f.id, { expected: f.expected });
  assert.equal(result.code, 'legacy-generation-refused');
  assert.equal(result.ok, undefined);
  assert.deepEqual(f.bots.read(f.id), mode === 'removed' ? null : replacement);
  if (mode === 'removed') assert.equal(fs.existsSync(f.bots.folder(f.id)), false);
});

test('fresh owner send initializes legacy identity before capture and normal turn emits usable scoped caller context', async t => {
  const f = fixture(t); let captured = false, ran = false;
  f.bots.captureRequirements = (_id, bot) => { assert.ok(bot.generationId); captured = true; return []; };
  assert.equal(f.bots.send(f.id, 'Continue my existing work', { owner: true }).ok, true);
  assert.equal(captured, true);
  const generation = f.bots.read(f.id).generationId;
  const base = path.join(f.root, 'caller-authority');
  f.bots.callerIssuer = bot => issueBotCaller(bot, { base });
  f.bots.run = async bot => {
    ran = true;
    const env = brainEnv(bot, {}), caller = resolveBotCaller({ ...env, CODEX_THREAD_ID: 'saved-codex-session' }, { base });
    assert.equal(caller.generationId, generation);
    assert.equal(caller.issuingTurnId, env.TERMFLEET_BOT_TURN_ID);
    assert.equal(env.TERMFLEET_BOT_GENERATION_ID, generation);
    assert.equal(bot.requirementsContext.generationId, generation);
    return { text: 'Fixture only' };
  };
  assert.equal((await f.bots.turn(f.id, 'Fixture context check')).text, 'Fixture only');
  assert.equal(ran, true);
  assert.equal(f.bots.read(f.id).sessions.codex, 'saved-codex-session');
});

test('unowned legacy turn never creates a generation or invokes a provider', async t => {
  const f = fixture(t); let ran = false;
  f.bots.run = async () => { ran = true; return { text: 'must not execute' }; };
  const result = await f.bots.turn(f.id, 'old queued work');
  assert.ok(result.error);
  assert.equal(ran, false);
  assert.deepEqual(f.bots.read(f.id), f.original);
});

test('a failed durability confirmation never returns migration success', t => {
  const f = fixture(t);
  f.bots.writeHelperState = bot => { f.bots.write(bot); throw Error('fixture fsync failure after rename'); };
  const result = f.bots.update(f.id, { expected: f.expected });
  assert.equal(result.code, 'legacy-generation-refused');
  assert.equal(result.ok, undefined);
});

test('busy legacy owner send cannot migrate or append before capture', t => {
  const f = fixture(t), before = f.bots.messages(f.id);
  f.bots.running.set(f.id, {});
  f.bots.captureRequirements = () => { throw Error('No capture before identity admission'); };
  assert.equal(f.bots.send(f.id, 'New owner instruction', { owner: true }).code, 'legacy-generation-refused');
  assert.deepEqual(f.bots.read(f.id), f.original);
  assert.deepEqual(f.bots.messages(f.id), before);
  assert.equal(fs.existsSync(f.bots.ownerWordsBase), false);
});

test('client chosen generation values cannot replace or initialize host identity', t => {
  const f = fixture(t);
  f.bots.update(f.id, { generationId: 'client-chosen', expected: f.expected });
  assert.equal(f.bots.read(f.id).generationId, null);
  const saved = { ...f.original, generationId: 'existing-host-generation' }; seedLegacyRecord(f.bots, saved);
  f.bots.update(f.id, { generationId: 'client-chosen' });
  assert.deepEqual(f.bots.read(f.id), {...saved,ownerAuthorityRevision:0});
});
