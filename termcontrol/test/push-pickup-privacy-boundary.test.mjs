// Self-contained D101 guard: existing modules only, actual legacy route behavior.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Push } from '../bridge/push.mjs';
import { handlePushRoutes } from '../bridge/push-routes.mjs';

test('an identity-free legacy wake cannot disclose the newest private notice', async t => {
  const root = fs.mkdtempSync('/tmp/tf-push-privacy-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const push = new Push({ dir: root, fetchImpl: () => { throw Error('No external submission is allowed.'); } });
  push.subscribe({ endpoint: 'https://push.invalid/owner-device' }, { ownerId: 'private-owner' });
  push.enqueueOnce(push.prepare({ title: 'Private title', body: 'Private answer', url: '/#bot:private' }, { key: 'private-publication' }));
  let response;
  assert.equal(await handlePushRoutes({ method: 'GET' }, {}, new URL('http://private.test/api/push/latest'), {
    push, currentUser: () => ({ id: 'another-private-account' }),
    json: (_res, status, value) => { response = { status, value }; },
  }), true);
  assert.equal(response.status, 200);
  assert.deepEqual(response.value.note, { id: 'termcontrol', title: 'TermControl', body: 'A bot has something for you.', url: '/' },
    'a route without recipient identity must return only a generic wake');
});
