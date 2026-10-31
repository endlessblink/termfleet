import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHostScopeIntake } from '../bridge/assignment-scope-intake.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scope-intake-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const checkout = path.join(root, 'project'), writable = path.join(root, 'bots'), directory = path.join(root, 'host-private', 'scope-authorizations');
  fs.mkdirSync(checkout); fs.mkdirSync(writable);
  let workspace = { groups: [{ id: 'saved-project', projectRoot: checkout, name: 'Project' }] };
  const host = () => createHostScopeIntake({ directory, readWorkspace: () => workspace, readBotWritableRoots: () => [writable], now: () => 100 });
  const input = { bot: { id: 'aaaaaaaaaaaa', generationId: '11111111-1111-4111-8111-111111111111' },
    msg: { id: 'original-owner', role: 'operator', text: 'Fix the test and verify it.', at: 1 },
    items: [{ id: 'R-1', msgId: 'original-owner', source: 'bot:aaaaaaaaaaaa', status: 'new', assigned: [] }],
    intent: { preset: 'local-coding-v1', projectId: 'saved-project' }, origin: 'authenticated-app' };
  return { root, directory, checkout, writable, input, host, workspace: value => { workspace = value; } };
}

test('the host issues an explicit restricted scope bound to the original saved request and registered project', t => {
  const f = fixture(t), grant = f.host().issue(f.input);
  assert.equal(grant.origin, 'authenticated-app');
  assert.equal(grant.ownerRef, 'original-owner');
  assert.deepEqual(grant.requestIds, ['R-1']);
  assert.equal(grant.scope.checkout, f.checkout);
  assert.deepEqual(grant.scope.writableRoots, [f.checkout]);
  for (const field of ['network', 'plugins', 'hooks', 'mcp', 'delegation', 'postExitShell']) assert.equal(grant.scope[field], false);
  assert.equal(grant.executionAllowed, false, 'intake authorization is not proof that a target enforces it');
  assert.equal(grant.authorizationGranted, true);
  assert.equal(grant.executionEnforced, false);
  assert.deepEqual(f.host().find({ botId: f.input.bot.id, generationId: f.input.bot.generationId, ownerRef: f.input.msg.id }), grant);
});

test('manager/routine/final origins and caller-chosen scope fields never issue a grant', t => {
  for (const inputChange of [input => ({ ...input, origin: 'manager' }), input => ({ ...input, origin: 'worker-final' }),
    input => ({ ...input, intent: { ...input.intent, checkout: '/' } }), input => ({ ...input, intent: { ...input.intent, network: true } }),
    input => ({ ...input, intent: { ...input.intent, preset: 'unrestricted' } })]) {
    const f = fixture(t); assert.throws(() => f.host().issue(inputChange(f.input)), /origin|preset|scope/);
    assert.equal(fs.existsSync(f.directory), false);
  }
});

test('unknown/ambiguous projects and unrelated canonical request owners fail closed', t => {
  for (const change of [f => { f.input.intent.projectId = 'unknown'; }, f => { f.workspace({ groups: [] }); },
    f => { f.workspace({ groups: [{ id: 'saved-project', projectRoot: f.checkout }, { id: 'duplicate', projectRoot: f.checkout }] }); },
    f => { f.input.items[0].msgId = 'other'; }, f => { f.input.items[0].source = 'bot:another'; }, f => { f.input.bot.generationId = null; }]) {
    const f = fixture(t); change(f); assert.throws(() => f.host().issue(f.input));
    assert.equal(fs.existsSync(f.directory), false);
  }
});

test('host authorization storage cannot be inside any bot-writable root or authorized checkout', t => {
  const f = fixture(t);
  assert.throws(() => createHostScopeIntake({ directory: path.join(f.writable, 'grants'), readWorkspace: () => ({}), readBotWritableRoots: () => [f.writable] }), /writable/);
  const host = createHostScopeIntake({ directory: path.join(f.checkout, 'grants'), readWorkspace: () => ({ groups: [{ id: 'saved-project', projectRoot: f.checkout }] }), readBotWritableRoots: () => [f.writable] });
  assert.throws(() => host.issue(f.input), /checkout|writable/);
});

test('identical intake retry is idempotent but changed intent and generation cannot replace original authority', t => {
  const f = fixture(t), host = f.host(), first = host.issue(f.input);
  assert.deepEqual(host.issue(f.input), first);
  assert.throws(() => host.issue({ ...f.input, origin: 'controlled-e2e' }), /changed|replace/);
  assert.equal(host.find({ botId: f.input.bot.id, generationId: '22222222-2222-4222-8222-222222222222', ownerRef: f.input.msg.id }), null);
  assert.equal(fs.readdirSync(f.directory).filter(file => file.endsWith('.json')).length, 1);
});

test('controlled E2E is labeled as such and never fabricated as a Noam quotation', t => {
  const f = fixture(t), grant = f.host().issue({ ...f.input, origin: 'controlled-e2e' });
  assert.equal(grant.origin, 'controlled-e2e');
  assert.equal(grant.authorizationLabel, 'Authorized controlled test request');
  assert.equal(grant.ownerText, undefined);
  assert.equal(grant.executionAllowed, false);
});

test('historical assignments and symlink ancestors cannot create new scope authority', t => {
  const f = fixture(t);
  f.input.items[0].assigned.push({ pane: 'old-worker', delivery: 'D-original', at: 1 });
  assert.throws(() => f.host().issue(f.input), /fresh canonical/);
  const alias = path.join(f.root, 'host-alias'); fs.symlinkSync(f.writable, alias, 'dir');
  assert.throws(() => createHostScopeIntake({ directory: path.join(alias, 'grants'), readWorkspace: () => ({}), readBotWritableRoots: () => [f.writable] }), /symlink/);
});
