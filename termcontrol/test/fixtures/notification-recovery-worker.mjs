import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Bots } from '../../bridge/bots.mjs';
import { Push } from '../../bridge/push.mjs';
import { moveToRecord } from '../../bridge/chat-record.mjs';

const [root, mode, store] = process.argv.slice(2);
assert.ok(path.resolve(root).startsWith(path.resolve(process.env.TMPDIR || '/tmp') + path.sep), 'private fixture root');
assert.equal(path.resolve(process.env.TC_CONFIG_DIR), path.resolve(root), 'private configuration only');
const ledger = path.join(root, 'effects.jsonl');
const effect = row => fs.appendFileSync(ledger, JSON.stringify(row) + '\n');
const push = new Push({ dir: path.join(root, 'push'), fetchImpl: async endpoint => {
  assert.equal(endpoint, 'https://push.invalid/private-device', 'fake transport accepts only its private synthetic recipient');
  effect({ kind: 'post', endpoint }); return { ok: true, status: 201 };
} });
const before = () => { if (mode === 'before-acceptance') process.exit(81); };
const after = () => { if (mode === 'after-acceptance') process.exit(82); };
const notify = Object.assign(note => { before(); const result = push.notify(note); after(); return result; }, {
  durableVersion: 1,
  prepare: (...args) => push.prepare(...args),
  enqueue: plan => { before(); const receipt = push.enqueueOnce(plan); after(); return mode === 'bad-receipt' ? null : receipt; },
  receipt: plan => push.receipt(plan),
});
if (mode === 'partial-adapter') delete notify.enqueue;
const bots = new Bots({ dir: path.join(root, 'bots'), fill: () => null, notify,
  callerIssuer: () => null,
  run: async (_bot, _text, options) => {
    assert.equal(options.engineRecovery, undefined, 'the durable result needs no provider read or execution');
    assert.ok(options.engineExecution, 'use an ordinary authoritative engine publication');
    effect({ kind: 'provider' });
    options.engineExecution.prepared({ threadId: 'private-thread', clientId: 'private-client' });
    options.engineExecution.accepted({ threadId: 'private-thread', clientId: 'private-client', turnId: 'private-turn' });
    return { text: 'The requested calculation is 42.' };
  },
});
bots.ownerWordsBase = path.join(root, 'owner-words');
for (const target of [bots.dir, bots.reqDir(), bots.ownerWordsBase, push.file]) {
  assert.equal(typeof target, 'string', 'private storage has an explicit identity');
  assert.ok(path.resolve(target).startsWith(path.resolve(root) + path.sep), 'all writes remain within the private fixture');
}
// This fixture isolates the publication contract; native launch is covered separately.
bots.preflight = () => ({ ok: true });
let id;
if (!['recover', 'legacy'].includes(mode)) {
  push.subscribe({ endpoint: 'https://push.invalid/private-device' }, { ownerId: 'private-owner' });
  const { bot } = bots.create({ name: 'Notification recovery probe', provider: 'codex', cwd: root });
  id = bot.id; fs.writeFileSync(path.join(root, 'bot-id'), id);
  if (store === 'record') await moveToRecord(bots.folder(id), { approved: true });
  bots.closing = true;
  bots.send(id, 'Calculate six times seven.', { owner: true });
  bots.closing = false; bots.drain(id);
} else {
  id = fs.readFileSync(path.join(root, 'bot-id'), 'utf8');
  if (mode === 'legacy') {
    const row = bots.strictTaskChat(id).find(entry => entry.execution);
    bots.withChatMutation(id, () => {
      bots.queues.change(id, row, row.state, { execution: { ...row.execution, publication: { ...row.execution.publication, notice: 'attempted' } } });
      bots.chat(id).sync();
    });
  }
  bots.resumeInterrupted();
}
const until = Date.now() + 5000;
while (bots.running.has(id) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10));
assert.equal(bots.running.has(id), false, 'publication recovery settled');
if (push.dispatchPending && !['bad-receipt', 'partial-adapter'].includes(mode)) await push.dispatchPending();
fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify({ rows: bots.strictTaskChat(id), push: push.read() }));
process.exit(0);
