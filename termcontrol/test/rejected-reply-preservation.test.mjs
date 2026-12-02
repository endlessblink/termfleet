import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Bots } from '../bridge/bots.mjs';

test('publication rejection keeps the exact draft and actionable reason across retries and restart', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-rejected-reply-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [folder, file] of [['.claude', '.credentials.json'], ['.codex', 'auth.json']]) {
    fs.mkdirSync(path.join(dir, folder)); fs.writeFileSync(path.join(dir, folder, file), '{}');
  }
  const draft = 'The fix is ready.\n```text\nGoal: Keep every byte\n' + 'Full original content\n'.repeat(500) + '```';
  let calls = 0;
  const socket = path.join(dir, 'daemon.sock'); fs.writeFileSync(socket, '');
  const bots = new Bots({ dir: path.join(dir, 'bots'), bins: { codex: 'fixture-codex', claude: 'fixture-claude' }, providerGate: () => {}, checks: { home: dir, socket }, run: async () => { calls++; return { text: draft }; } });
  const { bot } = bots.create({ name: 'Publication fixture', cwd: dir });
  assert.equal(bots.ownerWordsBase, bots.dir, 'synthetic receipts stay private before sending');
  bots.send(bot.id, 'Check the repair');
  for (let i = 0; i < 200 && bots.running.has(bot.id); i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(calls, 2, 'the initial reply gets one correction; a rejected correction is retained without another model call');
  const restarted = new Bots({ dir: bots.dir, checks: { home: dir } });
  const held = restarted.messages(bot.id).filter(row => row.publication?.state === 'rejected');
  assert.equal(held.length, 1, 'the same rejected draft is recoverable once, not duplicated');
  assert.equal(held[0].publication.draft, draft);
  assert.equal(held[0].publication.sha256, createHash('sha256').update(draft).digest('hex'));
  assert.match(held[0].publication.reason, /Try:/);
  assert.equal(held[0].role, 'error', 'rejection must not publish a successful handoff');
  assert.ok(held[0].publication.ownerMessageId);
  assert.equal(restarted.messages(bot.id).some(row => row.role === 'bot'), false);
});
