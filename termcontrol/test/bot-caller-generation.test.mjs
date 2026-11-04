import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { issueBotCaller, resolveBotCaller, BOT_CALLER_TOKEN_ENV } from '../../scripts/lib/bot-caller.mjs';
import { Bots } from '../bridge/bots.mjs';

const generationId = '00000000-0000-4000-8000-000000000001';
const issuingTurnId = '00000000-0000-4000-8000-000000000002';
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'caller-generation-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const options = { base: path.join(root, 'receipts'), now: 1000, ttlMs: 100 };
  const identity = { id: 'aaaaaaaaaaaa', name: 'Fixture', provider: 'codex', botFolder: path.join(root, 'bots', 'aaaaaaaaaaaa'), sessionId: null };
  return { root, options, identity };
}

test('version2 caller captures generation and turn with non-token filename reference', t => {
  const { options, identity } = fixture(t);
  const issued = issueBotCaller({ ...identity, generationId, issuingTurnId }, options);
  const env = { [BOT_CALLER_TOKEN_ENV]: issued.token };
  const ref = createHash('sha256').update(issued.token).digest('hex');
  const record = JSON.parse(fs.readFileSync(path.join(options.base, ref + '.json')));
  assert.equal(record.version, 2);
  assert.equal(record.generationId, generationId);
  assert.equal(record.issuingTurnId, issuingTurnId);
  const caller = resolveBotCaller(env, options);
  assert.equal(caller.callerReceiptRef, ref);
  assert.equal(caller.generationId, generationId);
  assert.equal(caller.issuingTurnId, issuingTurnId);
  assert.ok(!JSON.stringify(caller).includes(issued.token));
  issued.updateSession('new-session');
  assert.equal(resolveBotCaller({ ...env, CODEX_THREAD_ID: 'new-session' }, options).issuingTurnId, issuingTurnId);
  assert.throws(() => resolveBotCaller(env, { ...options, now: 1100 }));
  issued.revoke();
  assert.throws(() => resolveBotCaller(env, options));
});

test('legacy callers stay version1 without certification; partial or malformed new identities reject', t => {
  const { options, identity } = fixture(t);
  const legacy = issueBotCaller(identity, options);
  const caller = resolveBotCaller({ [BOT_CALLER_TOKEN_ENV]: legacy.token }, options);
  assert.equal(caller.callerReceiptRef, undefined);
  assert.equal(caller.generationId, undefined);
  for (const patch of [{ generationId }, { issuingTurnId }, { generationId: 'bad', issuingTurnId }, { generationId, issuingTurnId: 'bad' }]) {
    assert.throws(() => issueBotCaller({ ...identity, ...patch }, options), /Bot caller context/);
  }
  legacy.revoke();
});

test('version downgrade or partial stored generation cannot become a legacy valid caller', t => {
  const { options, identity } = fixture(t);
  for (const patch of [{ version: 1, generationId, issuingTurnId }, { version: 2, generationId }, { version: 2, generationId, issuingTurnId: 'bad' }]) {
    const issued = issueBotCaller(identity, options);
    const ref = createHash('sha256').update(issued.token).digest('hex');
    const file = path.join(options.base, ref + '.json');
    const record = JSON.parse(fs.readFileSync(file));
    fs.writeFileSync(file, JSON.stringify({ ...record, ...patch }));
    assert.throws(() => resolveBotCaller({ [BOT_CALLER_TOKEN_ENV]: issued.token }, options));
  }
});

test('new bot generation is persisted once and exact fresh turn reaches issuer; legacy not upgraded', async t => {
  const { root } = fixture(t), captured = [];
  const bots = new Bots({ dir: path.join(root, 'store'), fill: () => null, callerIssuer: fields => { captured.push(fields); return null; }, run: async () => ({ text: 'Fixture complete' }) });
  const { bot } = bots.create({ name: 'Generation fixture', provider: 'codex', cwd: root });
  const initial = bots.read(bot.id);
  assert.match(initial.generationId, /^[0-9a-f-]{36}$/);
  await bots.turn(bot.id, 'first');
  await bots.turn(bot.id, 'second');
  assert.equal(captured[0].generationId, initial.generationId);
  assert.equal(captured[1].generationId, initial.generationId);
  assert.match(captured[0].issuingTurnId, /^[0-9a-f-]{36}$/);
  assert.notEqual(captured[0].issuingTurnId, captured[1].issuingTurnId);
  assert.equal(bots.read(bot.id).generationId, initial.generationId);
  const legacy = { ...bots.read(bot.id), id: 'bbbbbbbbbbbb', name: 'Legacy fixture' };
  delete legacy.generationId;
  assert.equal(bots.write(legacy), false, 'ordinary writes cannot create an unowned bot');
  assert.equal(bots.read(legacy.id), null);
  assert.equal(bots.write(legacy, { create: true }), true, 'explicit legacy fixture creation preserves its missing generation');
  await bots.turn(legacy.id, 'legacy');
  assert.equal(captured.length, 2, 'an unowned legacy turn cannot issue a caller or launch');
  assert.equal(bots.read(legacy.id).generationId, undefined);
});
