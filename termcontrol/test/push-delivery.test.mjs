import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Push } from '../bridge/push.mjs';
import { createPushNotifier, resolvePushDelivery, pushPublicationPolicy } from '../bridge/push-delivery.mjs';
import { createAutomaticActionBarrier } from '../bridge/automation-pause.mjs';
import { handlePushRoutes } from '../bridge/push-routes.mjs';

const worker = fileURLToPath(new URL('./fixtures/push-delivery-worker.mjs', import.meta.url));
const endpoint = 'https://push.invalid/device';
const note = { title: 'Private result', body: 'Private complete result.', url: '/#bot:private' };
function fixture(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-push-delivery-')), posts = [];
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const push = new Push({ dir, fetchImpl: async url => { assert.match(url, /^https:\/\/push\.invalid\//); posts.push(url); return { ok: true, status: 201 }; }, ...options });
  return { dir, push, posts };
}
const subscribe = push => push.subscribe({ endpoint }, { ownerId: 'private-owner' });
const prepare = (push, key = 'original-publication') => push.prepare(note, { key });
function launch(dir, mode, index = '0') {
  return spawnSync(process.execPath, [worker, dir, mode, index], { encoding: 'utf8', timeout: 8000 });
}
function concurrent(dir, mode, index) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [worker, dir, mode, String(index)], { stdio: ['ignore', 'ignore', 'pipe'] });
    let error = ''; child.stderr.on('data', chunk => { error += chunk; });
    child.on('error', reject); child.on('exit', code => code === 0 ? resolve() : reject(Error(error || `Worker exited ${code}`)));
  });
}
test('immutable queue acceptance deduplicates exact plans without network effects', async t => {
  const { push, posts } = fixture(t); subscribe(push);
  const plan = prepare(push), snapshot = structuredClone(plan), first = push.enqueueOnce(plan);
  assert.deepEqual(push.enqueueOnce(plan), first); assert.deepEqual(push.receipt(plan), first);
  assert.equal(push.read().queue.length, 1); assert.deepEqual(plan, snapshot); assert.equal(posts.length, 0);
  assert.throws(() => push.enqueueOnce({ ...plan, body: 'changed' }), /identity/);
  await Promise.all([push.dispatchPending(), push.dispatchPending()]);
  assert.equal(posts.length, 1, 'only one recipient CAS wins');
  assert.equal(push.read().queue[0].deliveries[0].state, 'provider-accepted');
  assert.equal(createPushNotifier(push).durableVersion, 1);
});
for (const fault of ['missing', 'replaced', 'malformed']) test(`${fault} storage cannot re-create an accepted publication`, async t => {
  const { push, posts } = fixture(t); subscribe(push); const plan = prepare(push); push.enqueueOnce(plan);
  if (fault === 'missing') fs.unlinkSync(push.file);
  if (fault === 'replaced') fs.writeFileSync(push.file, JSON.stringify({ storeId: 'other', subscriptions: [], queue: [] }));
  if (fault === 'malformed') fs.writeFileSync(push.file, '{');
  assert.throws(() => push.enqueueOnce(plan)); assert.throws(() => push.receipt(plan));
  assert.equal(posts.length, 0);
});
test('empty recipients stay empty and later registration cannot inherit a notice', async t => {
  const { push, posts } = fixture(t); const plan = prepare(push); subscribe(push);
  assert.equal(push.enqueueOnce(plan).recipients, 0); await push.dispatchPending(); assert.equal(posts.length, 0);
});
test('registration preserves exact identity but owner changes cannot inherit old delivery', async t => {
  const { push, posts } = fixture(t), first = subscribe(push), plan = prepare(push);
  assert.equal(subscribe(push).id, first.id);
  const next = push.subscribe({ endpoint }, { ownerId: 'different-owner' }); assert.notEqual(next.id, first.id);
  push.enqueueOnce(plan); await push.dispatchPending(); assert.equal(posts.length, 0);
  assert.equal(push.read().queue[0].deliveries[0].state, 'revoked');
});
test('concurrent subscription and queue writers retain every unrelated entry', async t => {
  const { dir, push } = fixture(t); subscribe(push);
  for (let i = 0; i < 4; i++) fs.writeFileSync(path.join(dir, `plan-${i}.json`), JSON.stringify(prepare(push, `publication-${i}`)));
  await Promise.all(Array.from({ length: 4 }, (_, i) => [concurrent(dir, 'subscribe', i), concurrent(dir, 'enqueue', i)]).flat());
  assert.equal(push.read().subscriptions.length, 5); assert.equal(push.read().queue.length, 4);
});
test('a failed endpoint response never overwrites a subscription registered during fetch', async t => {
  let push;
  const f = fixture(t, { fetchImpl: async url => {
    assert.equal(url, endpoint);
    push.subscribe({ endpoint: 'https://push.invalid/new-device' }, { ownerId: 'private-owner' });
    return { ok: false, status: 410 };
  } }); push = f.push; subscribe(push); await push.notify(note);
  assert.deepEqual(push.read().subscriptions.map(sub => sub.endpoint), ['https://push.invalid/new-device']);
});
test('lost provider response remains unknown and is never automatically retried', async t => {
  let calls = 0;
  const { dir, push } = fixture(t, { fetchImpl: async url => { assert.equal(url, endpoint); calls++; throw Error('Synthetic response loss'); } });
  subscribe(push); const plan = prepare(push); push.enqueueOnce(plan); await push.dispatchPending();
  const reopened = new Push({ dir, fetchImpl: async () => { throw Error('Must not dispatch'); } });
  await reopened.dispatchPending(); assert.equal(calls, 1);
  assert.equal(reopened.read().queue[0].deliveries[0].state, 'unknown');
});
for (const [mode, code, state, posts] of [['before-submit', 92, 'provider-accepted', 1], ['during-submit', 91, 'unknown', 1]]) {
 test(`process crash ${mode} is recovered according to exact submission evidence`, t => {
  const { dir, push } = fixture(t); subscribe(push); push.enqueueOnce(prepare(push));
  const crashed = launch(dir, mode); assert.equal(crashed.status, code, crashed.stderr);
  const recovered = launch(dir, 'recover'); assert.equal(recovered.status, 0, recovered.stderr);
  assert.equal(push.read().queue[0].deliveries[0].state, state);
  assert.equal(fs.readFileSync(path.join(dir, 'posts.jsonl'), 'utf8').trim().split('\n').length, posts);
  const again = launch(dir, 'recover'); assert.equal(again.status, 0, again.stderr);
  assert.equal(fs.readFileSync(path.join(dir, 'posts.jsonl'), 'utf8').trim().split('\n').length, posts);
 });
}
for (const mode of ['suppressed-before-finish', 'revoked-before-finish']) {
 test(`crash ${mode} settles its proven local no-submit operation`, t => {
  const { dir, push } = fixture(t); subscribe(push); push.enqueueOnce(prepare(push));
  const crashed = launch(dir, mode); assert.equal(crashed.status, 93, crashed.stderr);
  const recovered = launch(dir, 'recover'); assert.equal(recovered.status, 0, recovered.stderr);
  assert.equal(fs.existsSync(path.join(dir, 'posts.jsonl')), false);
  const result = JSON.parse(fs.readFileSync(path.join(dir, 'result-recover-0.json'), 'utf8'));
  assert.equal(result.automatic.retained.length, 0);
  assert.equal(result.automatic.deliveries.length, 1);
  assert.equal(result.automatic.deliveries[0].state, 'failed-before-effect');
 });
}
test('old unknown delivery debt and acceptance receipts survive more than fifty new notices', async t => {
  const { push } = fixture(t, { fetchImpl: async () => { throw Error('Synthetic response loss'); } });
  subscribe(push); const old = prepare(push); push.enqueueOnce(old); await push.dispatchPending();
  for (let i = 0; i < 51; i++) push.enqueueOnce(prepare(push, `later-${i}`));
  assert.equal(push.read().queue.length, 52); assert.equal(push.read().queue[0].deliveries[0].state, 'unknown');
  assert.equal(push.receipt(old).noticeId, old.id);
});
test('registered drain waits for an active POST and stops before the next recipient', async t => {
  let finish, started;
  const entered = new Promise(resolve => { started = resolve; });
  const { dir, push, posts } = fixture(t, { fetchImpl: async url => { posts.push(url); started(); return await new Promise(resolve => { finish = resolve; }); } });
  const automatic = createAutomaticActionBarrier({ operationsDir: path.join(dir, 'operations'), env: {} }); push.automatic = automatic;
  subscribe(push); push.subscribe({ endpoint: 'https://push.invalid/second' }, { ownerId: 'private-owner' });
  push.enqueueOnce(prepare(push));
  const dispatch = automatic.run(() => push.dispatchPending(), { label: 'push-notification-recovery', scheduled: true });
  await entered; assert.equal(automatic.status().active.length, 2);
  automatic.beginDrain(); assert.ok(automatic.status().active.length);
  finish({ ok: true, status: 201 }); await dispatch;
  assert.equal(automatic.status().active.length, 0); assert.equal(posts.length, 1);
  assert.deepEqual(push.read().queue[0].deliveries.map(row => row.state), ['provider-accepted', 'not-submitted']);
});
test('pause, mute and exact publication identity are rechecked before dispatch', async t => {
  let policy = { hold: 'paused' };
  const { push, posts } = fixture(t, { policy: () => policy }); subscribe(push); push.enqueueOnce(prepare(push));
  await push.dispatchPending(); assert.equal(push.read().queue[0].deliveries[0].state, 'not-submitted');
  policy = { suppress: 'muted' }; await push.dispatchPending(); assert.equal(posts.length, 0);
  assert.equal(push.read().queue[0].deliveries[0].state, 'suppressed');
  const plan = push.prepare(note, { key: 'publication', botId: 'bot', generationId: 'generation', stopId: null });
  const bot = { id: 'bot', generationId: 'generation' };
  const bots = { read: () => bot, strictTaskChat: () => [{ enginePublication: 'publication' }, { execution: { publicationKey: 'publication', publication: { notice: { plan } } } }] };
  assert.deepEqual(pushPublicationPolicy(bots, plan), {});
  bot.paused = true; assert.equal(pushPublicationPolicy(bots, plan).hold, 'bot paused');
  bot.paused = false; bot.notify = false; assert.equal(pushPublicationPolicy(bots, plan).suppress, 'notifications muted');
  bot.notify = true; bot.generationId = 'changed'; assert.equal(pushPublicationPolicy(bots, plan).suppress, 'publication authority changed');
});
test('transient source readback failure leaves a retryable unsent notice in the same process', async t => {
  let healthy = false;
  const { dir, push, posts } = fixture(t, { policy: () => { if (!healthy) throw Error('Synthetic chat readback failure'); return {}; } });
  const automatic = createAutomaticActionBarrier({ operationsDir: path.join(dir, 'operations'), env: {} }); push.automatic = automatic;
  subscribe(push); push.enqueueOnce(prepare(push));
  await assert.doesNotReject(() => automatic.run(() => push.dispatchPending(), { label: 'push-notification-recovery', scheduled: true }));
  assert.equal(posts.length, 0); assert.equal(automatic.status().retained.length, 0);
  assert.equal(push.read().queue[0].deliveries[0].state, 'not-submitted');
  healthy = true;
  await automatic.run(() => push.dispatchPending(), { label: 'push-notification-recovery', scheduled: true });
  assert.equal(posts.length, 1); assert.equal(automatic.status().retained.length, 0);
});
test('subscribe route binds the authenticated principal and rechecks maintenance', async t => {
  const { push } = fixture(t); let checks = 0, response;
  const req = { method: 'POST' }, url = new URL('https://private.invalid/api/push/subscribe');
  await handlePushRoutes(req, {}, url, { push, readJson: async () => ({ subscription: { endpoint }, ownerId: 'forged' }),
    json: (_res, code, value) => { response = { code, value }; }, currentUser: () => ({ id: 'authenticated-owner' }), maintenanceAdmission: { assertCurrent: () => { checks++; } } });
  assert.equal(response.code, 200); assert.equal(checks, 1); assert.equal(push.read().subscriptions[0].ownerId, 'authenticated-owner');
  assert.equal(push.latest(), null);
});
test('queue receipt resolver refuses mismatched or missing evidence', t => {
  const { push } = fixture(t); subscribe(push); const plan = prepare(push); push.enqueueOnce(plan);
  assert.equal(resolvePushDelivery({ reference: { source_id: `push:${plan.id}`, pane_id: `subscription:${plan.recipients[0].id}` } }, push.file), null);
});
test('all store writers reject deleted receipts and rollback of an uncertain attempt', async t => {
  const { push } = fixture(t, { fetchImpl: async () => { throw Error('Synthetic response loss'); } });
  subscribe(push); const plan = prepare(push); push.enqueueOnce(plan); await push.dispatchPending();
  const before = fs.readFileSync(push.file, 'utf8');
  assert.throws(() => push.mutate(data => { data.queue = []; }), /cannot be deleted/);
  assert.throws(() => push.mutate(data => { const delivery = data.queue[0].deliveries[0]; delivery.state = 'not-submitted'; delete delivery.attemptId; }), /rolled back/);
  assert.equal(fs.readFileSync(push.file, 'utf8'), before);
});
test('a rotated endpoint receives only notices prepared after its registration', async t => {
  const { push, posts } = fixture(t); subscribe(push); const old = prepare(push);
  push.subscribe({ endpoint: 'https://push.invalid/rotated' }, { ownerId: 'private-owner' });
  push.enqueueOnce(old); await push.dispatchPending();
  assert.deepEqual(posts, [endpoint]);
  assert.equal(push.latest().recipients, undefined, 'the public preview exposes no recipient details');
});
