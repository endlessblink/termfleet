// Self-contained D101 guard: the old revision already has every imported module.
// Scope: canonical publication -> durable notification acceptance across process
// death. HTTP and provider execution are private fakes; phone delivery is not proved.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Bots } from '../bridge/bots.mjs';
import { Push } from '../bridge/push.mjs';
import { moveToRecord } from '../bridge/chat-record.mjs';
import { chatStore } from '../bridge/chat-store.mjs';

async function worker(root, mode, store) {
  assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep));
  assert.equal(path.resolve(process.env.TC_CONFIG_DIR), path.resolve(root));
  const ledger = path.join(root, 'effects.jsonl');
  const effect = kind => fs.appendFileSync(ledger, JSON.stringify({ kind }) + '\n');
  const push = new Push({ dir: path.join(root, 'push'), fetchImpl: async endpoint => {
    assert.equal(endpoint, 'https://push.invalid/standalone-device'); effect('fake-post'); return { ok: true, status: 201 };
  } });
  const stopBeforeAcceptance = () => { if (mode === 'crash') process.exit(81); };
  const notify = Object.assign(note => { stopBeforeAcceptance(); return push.notify(note); }, {
    durableVersion: 1,
    prepare: (...args) => push.prepare(...args),
    enqueue: plan => { stopBeforeAcceptance(); return push.enqueueOnce(plan); },
    receipt: plan => push.receipt(plan),
  });
  const bots = new Bots({ dir: path.join(root, 'bots'), fill: () => null, notify, callerIssuer: () => null,
    run: async (_bot, _text, options) => {
      assert.equal(mode, 'crash', 'notification recovery cannot run another provider turn');
      assert.ok(options.engineExecution); effect('fake-provider');
      options.engineExecution.prepared({ threadId: 'private-thread', clientId: 'private-client' });
      options.engineExecution.accepted({ threadId: 'private-thread', clientId: 'private-client', turnId: 'private-turn' });
      return { text: 'The private calculation is 42.' };
    },
  });
  bots.ownerWordsBase = path.join(root, 'owner-words');
  for (const value of [bots.dir, bots.reqDir(), bots.ownerWordsBase, push.file]) {
    assert.equal(typeof value, 'string'); assert.ok(path.resolve(value).startsWith(path.resolve(root) + path.sep));
  }
  bots.preflight = () => ({ ok: true });
  let id;
  if (mode === 'crash') {
    push.subscribe({ endpoint: 'https://push.invalid/standalone-device' }, { ownerId: 'private-owner' });
    const { bot } = bots.create({ name: 'Private acceptance probe', cwd: root, provider: 'codex' });
    id = bot.id; fs.writeFileSync(path.join(root, 'bot-id'), id);
    if (store === 'record') await moveToRecord(bots.folder(id), { approved: true });
    bots.closing = true; bots.send(id, 'Calculate six times seven.', { owner: true }); bots.closing = false; bots.drain(id);
  } else {
    id = fs.readFileSync(path.join(root, 'bot-id'), 'utf8'); bots.resumeInterrupted();
  }
  const until = Date.now() + 5000;
  while (bots.running.has(id) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(bots.running.has(id), false);
  if (typeof push.dispatchPending === 'function') await push.dispatchPending();
  fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify({ rows: bots.strictTaskChat(id), queue: push.read().queue }));
}

if (process.argv[2] === 'notification-acceptance-worker') {
  await worker(...process.argv.slice(3));
} else {
  const file = fileURLToPath(import.meta.url);
  for (const store of ['file', 'record']) test(`publication crash retains notification acceptance debt until an exact queue receipt (${store})`, t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-notice-boundary-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const launch = mode => spawnSync(process.execPath, [file, 'notification-acceptance-worker', root, mode, store], {
      env: { ...process.env, TC_CONFIG_DIR: root, TC_NO_TERMINAL_HEALTH: '1' }, encoding: 'utf8', timeout: 10000,
    });
    const crash = launch('crash'); assert.equal(crash.status, 81, crash.stderr || crash.error?.message);
    const id = fs.readFileSync(path.join(root, 'bot-id'), 'utf8');
    const original = chatStore(path.join(root, 'bots', id)).text().split('\n').filter(Boolean).map(JSON.parse).find(row => row.enginePublication);
    assert.ok(original, 'the canonical answer is durable before the injected crash');
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'push', 'push.json'), 'utf8')).queue.length, 0);
    const recovery = launch('recover'); assert.equal(recovery.status, 0, recovery.stderr || recovery.error?.message);
    const result = JSON.parse(fs.readFileSync(path.join(root, 'result.json'), 'utf8'));
    assert.deepEqual(result.rows.filter(row => row.enginePublication), [original], 'one unchanged canonical answer');
    // The old attempted-before-enqueue implementation reaches this assertion
    // with queue length zero, even though it has already settled the answer.
    assert.equal(result.queue.length, 1, 'restart must recover the unsent durable notification acceptance debt');
    const publication = result.rows.find(row => row.execution).execution.publication;
    assert.equal(publication.notice.state, 'queued');
    assert.equal(publication.notice.receipt.kind, 'push-queue-acceptance');
    assert.equal(publication.notice.receipt.planDigest, result.queue[0].digest);
    assert.equal(publication.tail, 'done');
    const effects = fs.readFileSync(path.join(root, 'effects.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.deepEqual(effects.map(row => row.kind), ['fake-provider', 'fake-post']);
  });
}
