import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { createAuthenticatedScopeIntake, createAuthenticatedScopeLookup, knownManagerWriteRoots } from '../bridge/authenticated-scope-intake.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'authenticated-scope-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = path.join(root, 'config'), checkout = path.join(root, 'project');
  fs.mkdirSync(checkout);
  let bots;
  const intake = createAuthenticatedScopeIntake({ getBots: () => bots, env: { TC_CONFIG_DIR: config },
    readWorkspace: () => ({ groups: [{ id: 'project', projectRoot: checkout }] }) });
  bots = new Bots({ dir: path.join(config, 'bots'), fill: () => null, providerGate: () => {}, onScopeIntake: intake });
  bots.ownerWordsBase = path.join(root, 'owner');
  const { bot } = bots.create({ name: 'Composition fixture', cwd: checkout, provider: 'codex', fallback: 'none' });
  const grants = () => fs.existsSync(path.join(config, 'scope-authorizations'))
    ? fs.readdirSync(path.join(config, 'scope-authorizations')).map(name => JSON.parse(fs.readFileSync(path.join(config, 'scope-authorizations', name), 'utf8'))) : [];
  return { bots, bot, root, checkout, config, grants };
}

test('actual Bots composition saves authenticated scope before routing or dispatch', t => {
  const f = fixture(t);
  let routed = 0, drained = 0;
  f.bots.withTags = () => { routed++; assert.equal(f.grants().length, 1); return 'scoped work'; };
  f.bots.drain = () => { drained++; assert.equal(f.grants()[0].authorizationGranted, true); };
  const result = f.bots.send(f.bot.id, 'Inspect the local test.', { owner: true,
    scopeIntent: { preset: 'local-coding-v1', projectId: 'project' } });
  assert.equal(result.ok, true); assert.equal(routed, 1); assert.equal(drained, 1);
  const grant = f.grants()[0];
  assert.equal(grant.origin, 'authenticated-app'); assert.equal(grant.ownerRef, result.message.id);
  assert.equal(grant.generationId, f.bots.read(f.bot.id).generationId);
  assert.equal(grant.scope.checkout, f.checkout); assert.equal(grant.executionEnforced, false);
  assert.equal(f.bots.read(f.bot.id).scopeIntakes[result.message.id].state, 'accepted');
  const lookup = createAuthenticatedScopeLookup({ getBots: () => f.bots,
    env: { TC_CONFIG_DIR: f.config }, readWorkspace: () => ({ groups: [{ id: 'project', projectRoot: f.checkout }] }) });
  assert.equal(lookup({ botId: f.bot.id, ownerRef: result.message.id, generationId: grant.generationId }).bindingSha256, grant.bindingSha256);
  assert.equal(lookup({ botId: f.bot.id, ownerRef: result.message.id, generationId: 'other' }), null);
});

test('unrecognized scope fields and unsafe declared storage hold the saved request before dispatch', t => {
  for (const kind of ['extra-field', 'unknown-project', 'store-in-workroot', 'nonowner']) {
    const f = fixture(t);
    const intent = { preset: 'local-coding-v1', projectId: kind === 'unknown-project' ? 'unknown' : 'project' };
    if (kind === 'extra-field') intent.origin = 'controlled-e2e';
    if (kind === 'store-in-workroot') { const bot = f.bots.read(f.bot.id); bot.cwd = f.config; f.bots.write(bot); }
    f.bots.withTags = () => assert.fail('held request must not route');
    f.bots.drain = () => assert.fail('held request must not dispatch');
    const result = f.bots.send(f.bot.id, 'Inspect the local test.', { owner: kind !== 'nonowner', scopeIntent: intent });
    assert.equal(result.ok, false); assert.equal(result.held, true); assert.equal(f.grants().length, 0);
    assert.equal(f.bots.messages(f.bot.id).filter(row => row.role === 'operator').length, 1);
  }
});

test('declared-root check includes actual checkout and rejects unknown inventory without claiming tool isolation', t => {
  const f = fixture(t), roots = knownManagerWriteRoots(f.bots, { TC_CONFIG_DIR: f.config });
  assert.ok(roots.includes(f.checkout)); assert.ok(roots.includes(f.bots.dir));
  assert.equal(roots.includes(path.join(f.config, 'scope-authorizations')), false);
  assert.throws(() => knownManagerWriteRoots({ dir: f.bots.dir, list: () => [{ id: 'missing' }], read: () => null }), /coverage/);
});

test('server composes host issuer and carries only explicit authenticated send scope intent', () => {
  const source = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.match(source, /onScopeIntake: createAuthenticatedScopeIntake\(\{ getBots: \(\) => bots, readWorkspace \}\)/);
  const auth = source.indexOf('if (!currentUser(req))');
  const scopeSend = source.indexOf('scopeIntent: body.scopeIntent');
  assert.ok(auth >= 0 && scopeSend > auth);
  assert.equal((source.match(/scopeIntent: body\.scopeIntent/g) || []).length, 1);
});
