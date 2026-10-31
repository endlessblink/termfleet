import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHostScopeIntake } from '../bridge/assignment-scope-intake.mjs';
import { readAssignmentScopeSources } from '../../scripts/lib/scope-sources.mjs';

test('client source joins private host grant, actual current bot, original chat and canonical ledger without signed-word impersonation', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scope-source-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = path.join(root, 'config'), checkout = path.join(root, 'project'), botRoot = path.join(config, 'bots');
  const botFolder = path.join(botRoot, 'aaaaaaaaaaaa'), req = path.join(config, 'requirements');
  fs.mkdirSync(botFolder, { recursive: true }); fs.mkdirSync(req); fs.mkdirSync(checkout);
  const bot = { id: 'aaaaaaaaaaaa', generationId: '11111111-1111-4111-8111-111111111111', cwd: checkout,
    inflight: { issuingTurnId: '22222222-2222-4222-8222-222222222222' } };
  const msg = { id: 'test-request', role: 'operator', text: 'Controlled test: inspect the fixture.' };
  fs.writeFileSync(path.join(botFolder, 'bot.json'), JSON.stringify(bot));
  fs.writeFileSync(path.join(botFolder, 'chat.jsonl'), JSON.stringify(msg) + '\n');
  fs.writeFileSync(path.join(req, 'ledger.jsonl'), JSON.stringify({ e: 'capture', id: 'R-1', msgId: msg.id,
    source: `bot:${bot.id}`, words: msg.text, at: 1 }) + '\n');
  const workspace = () => ({ groups: [{ id: 'project', projectRoot: checkout }] });
  const host = createHostScopeIntake({ directory: path.join(config, 'scope-authorizations'), readWorkspace: workspace,
    readBotWritableRoots: () => [botRoot, checkout] });
  const grant = host.issue({ bot, msg, items: [{ id: 'R-1', msgId: msg.id, source: `bot:${bot.id}`, status: 'new', assigned: [] }],
    intent: { preset: 'local-coding-v1', projectId: 'project' }, origin: 'controlled-e2e' });
  const caller = { botFolder, botId: bot.id, generationId: bot.generationId };
  const read = () => readAssignmentScopeSources(caller, { ownerRef: msg.id, requestIds: ['R-1'] },
    { env: { TC_CONFIG_DIR: config }, readWorkspaceSource: workspace });
  const source = read();
  assert.equal(source.scopeGrant.bindingSha256, grant.bindingSha256);
  assert.equal(source.scopeGrant.origin, 'controlled-e2e');
  assert.equal(source.owner.text, msg.text); assert.equal(source.items[0].msgId, msg.id);
  assert.equal(source.issuingTurnId, bot.inflight.issuingTurnId);
  fs.writeFileSync(path.join(botFolder, 'chat.jsonl'), JSON.stringify({ ...msg, text: 'Tampered text.' }) + '\n');
  assert.equal(read().scopeGrant, null);
  fs.writeFileSync(path.join(botFolder, 'bot.json'), JSON.stringify({ ...bot, generationId: '33333333-3333-4333-8333-333333333333' }));
  assert.throws(read, /generation changed/);
});
