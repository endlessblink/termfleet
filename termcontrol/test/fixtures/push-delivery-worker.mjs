import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Push } from '../../bridge/push.mjs';
import { resolvePushDelivery } from '../../bridge/push-delivery.mjs';
import { createAutomaticActionBarrier } from '../../bridge/automation-pause.mjs';

const [root, mode, index = '0'] = process.argv.slice(2);
assert.ok(path.resolve(root).startsWith(path.resolve(process.env.TMPDIR || '/tmp') + path.sep));
const file = path.join(root, 'push.json');
const automatic = createAutomaticActionBarrier({ operationsDir: path.join(root, 'operations'), env: {},
  settleDelivery: row => resolvePushDelivery(row, file) });
const push = new Push({ dir: root, automatic, fetchImpl: async endpoint => {
  assert.match(endpoint, /^https:\/\/push\.invalid\/[a-z0-9-]+$/);
  fs.appendFileSync(path.join(root, 'posts.jsonl'), JSON.stringify({ endpoint }) + '\n');
  if (mode === 'during-submit') process.exit(91);
  return { ok: true, status: 201 };
} });
if (mode === 'before-submit') {
  const delivery = automatic.delivery.bind(automatic);
  automatic.delivery = (reference, _action) => delivery(reference, () => process.exit(92));
}
if (['suppressed-before-finish', 'revoked-before-finish'].includes(mode)) {
  if (mode === 'suppressed-before-finish') push.seen();
  else push.subscribe({ endpoint: 'https://push.invalid/device' }, { ownerId: 'new-private-owner' });
  const mutate = push.mutate.bind(push);
  push.mutate = (...args) => {
    const result = mutate(...args);
    if (push.read().queue.some(entry => entry.deliveries?.some(row => ['suppressed', 'revoked'].includes(row.state) && !row.attemptId))) process.exit(93);
    return result;
  };
}
if (mode === 'subscribe') push.subscribe({ endpoint: `https://push.invalid/device-${index}` }, { ownerId: 'private-owner' });
else if (mode === 'enqueue') push.enqueueOnce(JSON.parse(fs.readFileSync(path.join(root, `plan-${index}.json`), 'utf8')));
else await push.dispatchPending();
fs.writeFileSync(path.join(root, `result-${mode}-${index}.json`), JSON.stringify({ push: push.read(), automatic: automatic.status() }));
