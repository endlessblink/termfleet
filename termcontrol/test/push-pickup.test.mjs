import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Push } from '../bridge/push.mjs';
import { resolvePushDelivery } from '../bridge/push-delivery.mjs';
import { handlePushRoutes } from '../bridge/push-routes.mjs';
import { createAutomaticActionBarrier } from '../bridge/automation-pause.mjs';
import { privateProcessEnvironment, privateProcessSpec } from '../../scripts/lib/private-process-boundary.mjs';

const endpoint = 'https://push.invalid/pickup', owner = 'private-owner';
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const note = { title: 'Private title', body: 'Private result text', url: '/#bot:private', force: true };
function fixture(t, { legacy = false, ...options } = {}) {
  const dir = fs.mkdtempSync('/tmp/tf-pickup-state-'), posts = [], clock = { at: 1_000_000 };
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const push = new Push({ dir, now: () => clock.at, fetchImpl: async url => {
    assert.equal(url, endpoint); posts.push(url); return { ok: true, status: 201 };
  }, ...options });
  push.subscribe({ endpoint }, { ownerId: owner, ...(!legacy ? { pickupVersion: 1 } : {}) });
  return { dir, push, posts, clock };
}
function identity(plan) {
  const recipient = plan.recipients[0];
  return { endpoint, storeId: plan.storeId, noticeId: plan.id, planDigest: plan.digest, recipientId: recipient.id, epoch: recipient.pickupEpoch };
}
async function enqueue(push, key = 'private-publication', content = note) {
  const plan = push.prepare(content, { key }); push.enqueueOnce(plan); await push.dispatchPending(); return plan;
}
async function route(push, pathname, body, { ownerId = owner, admission = () => {} } = {}) {
  let response;
  assert.equal(await handlePushRoutes({ method: pathname.endsWith('/latest') ? 'GET' : 'POST' }, {}, new URL(`http://private.test${pathname}`), {
    push, currentUser: () => ownerId ? { id: ownerId } : null, maintenanceAdmission: { assertCurrent: admission },
    readJson: async () => body, json: (_res, status, value) => { response = { status, value }; },
  }), true);
  return response;
}

test('pickup epoch is stable for the exact registration and only enters new plans', t => {
  const { push } = fixture(t, { legacy: true });
  const old = push.prepare(note, { key: 'old' }), before = JSON.stringify(old);
  const upgraded = push.subscribe({ endpoint }, { ownerId: owner, pickupVersion: 1 });
  assert.deepEqual(push.subscribe({ endpoint }, { ownerId: owner }), upgraded, 'an older page cannot remove the epoch');
  assert.deepEqual(push.subscribe({ endpoint }, { ownerId: owner, pickupVersion: 1 }), upgraded);
  assert.equal(JSON.stringify(old), before); assert.equal(Object.hasOwn(old.recipients[0], 'pickupEpoch'), false);
  assert.equal(push.prepare(note, { key: 'new' }).recipients[0].pickupEpoch, upgraded.pickup.epoch);
  const changed = push.subscribe({ endpoint }, { ownerId: 'another-owner', pickupVersion: 1 });
  assert.notEqual(changed.id, upgraded.id); assert.notEqual(changed.pickup.epoch, upgraded.pickup.epoch);
});

test('pending readback and unsupported registration never create presentation grants', async t => {
  const { push } = fixture(t); const plan = await enqueue(push), before = fs.readFileSync(push.file, 'utf8');
  const pending = push.pending(owner, { endpoint });
  assert.deepEqual(pending.items, [{ ...Object.fromEntries(Object.entries(identity(plan)).filter(([key]) => key !== 'endpoint')), state: 'pending' }]);
  assert.equal(fs.readFileSync(push.file, 'utf8'), before);
  assert.throws(() => push.subscribe({ endpoint }, { ownerId: owner, pickupVersion: 77 }), /Unsupported/);
  assert.equal(fs.readFileSync(push.file, 'utf8'), before);
});

for (const [field, value] of [['storeId', 'wrong-store'], ['noticeId', 'wrong-notice'], ['planDigest', 'wrong-digest'],
  ['recipientId', 'wrong-recipient'], ['epoch', 'wrong-epoch'], ['endpoint', 'https://push.invalid/other']]) {
  test(`changed ${field} cannot claim or acknowledge another exact notice`, async t => {
    const { push } = fixture(t); const plan = await enqueue(push), input = identity(plan);
    const grant = push.claim(owner, input), before = fs.readFileSync(push.file, 'utf8');
    assert.throws(() => push.claim(owner, { ...input, [field]: value }));
    assert.throws(() => push.presentationReceipt(owner, { ...input, [field]: value, claimId: grant.claimId, kind: 'observed-present' }));
    assert.equal(fs.readFileSync(push.file, 'utf8'), before);
  });
}

test('account identity comes from authentication, including receipts', async t => {
  const { push } = fixture(t); const plan = await enqueue(push), input = identity(plan);
  const before = fs.readFileSync(push.file, 'utf8');
  assert.equal((await route(push, '/api/push/pending', { endpoint, ownerId: owner }, { ownerId: null })).status, 401);
  assert.equal((await route(push, '/api/push/claim', { ...input, ownerId: owner }, { ownerId: 'another-owner' })).status, 409);
  assert.equal(fs.readFileSync(push.file, 'utf8'), before);
  const grant = push.claim(owner, input);
  assert.throws(() => push.presentationReceipt('another-owner', { ...input, claimId: grant.claimId, kind: 'observed-present' }));
});

test('a claim survives restart and elapsed time as explicit uncertain debt, never another grant', async t => {
  const { push, dir, clock, posts } = fixture(t); const plan = await enqueue(push), input = identity(plan);
  const grant = push.claim(owner, input);
  // The phone sees the plain Hebrew wording (phone-words.mjs): a bot's own message reads "<bot> ענה".
  assert.equal(grant.state, 'granted'); assert.deepEqual(grant.note, { title: `${note.title} ענה`, body: note.body, url: note.url, kind: 'finished' });
  clock.at += 365 * 86400_000;
  const reopened = new Push({ dir, now: () => clock.at });
  assert.deepEqual(reopened.claim(owner, input), { state: 'uncertain', claimId: grant.claimId });
  assert.equal(reopened.pending(owner, { endpoint }).items[0].state, 'uncertain');
  assert.throws(() => reopened.mutate(data => { delete data.queue[0].presentations; }), /reset or replaced/);
  assert.equal(posts.length, 1);
});

test('receipts require an existing exact claim and keep their truthful observation type', async t => {
  const { push } = fixture(t); const plan = await enqueue(push), input = identity(plan);
  assert.throws(() => push.presentationReceipt(owner, { ...input, claimId: 'invented', kind: 'observed-present' }), /claim changed/);
  const grant = push.claim(owner, input);
  assert.throws(() => push.presentationReceipt(owner, { ...input, claimId: grant.claimId, kind: 'user-read' }), /Unknown/);
  assert.throws(() => push.presentationReceipt(owner, { ...input, claimId: 'other-claim', kind: 'observed-present' }), /claim changed/);
  const received = push.presentationReceipt(owner, { ...input, claimId: grant.claimId, kind: 'display-request-resolved' });
  assert.equal(received.receipt.kind, 'display-request-resolved');
  assert.deepEqual(push.presentationReceipt(owner, { ...input, claimId: grant.claimId, kind: 'observed-present' }), received);
  assert.equal(push.pending(owner, { endpoint }).items.length, 0);
  assert.deepEqual(push.claim(owner, input), { state: 'acknowledged', claimId: grant.claimId });
});

test('source policy, pause, drain and presence block only new grants', async t => {
  const automatic = { paused: false, draining: false, delivery: (_reference, action) => action() };
  let policy = {};
  const { push } = fixture(t, { automatic, policy: () => policy });
  const plan = await enqueue(push), input = identity(plan);
  for (const state of [{ hold: 'bot paused' }, { suppress: 'notifications muted' }, { suppress: 'publication authority changed' }]) {
    policy = state; assert.equal(push.claim(owner, input).state, 'held');
  }
  policy = {}; automatic.paused = true; assert.equal(push.claim(owner, input).state, 'held');
  automatic.paused = false; automatic.draining = true; assert.equal(push.claim(owner, input).state, 'held');
  automatic.draining = false;
  const grant = push.claim(owner, input); assert.equal(grant.state, 'granted');
  automatic.draining = true; policy = { suppress: 'changed since display' };
  assert.equal(push.presentationReceipt(owner, { ...input, claimId: grant.claimId, kind: 'observed-present' }).state, 'acknowledged');
  automatic.draining = false; policy = {};
  const visible = await enqueue(push, 'visible', { ...note, force: false }); push.seen();
  assert.equal(push.claim(owner, identity(visible)).reason, 'app open');
});

test('sealed maintenance refuses HTTP receipt mutation without losing its old claim', async t => {
  const { push } = fixture(t); const plan = await enqueue(push), input = identity(plan), grant = push.claim(owner, input);
  const body = { ...input, claimId: grant.claimId, kind: 'observed-present' }, before = fs.readFileSync(push.file, 'utf8');
  assert.equal((await route(push, '/api/push/receipt', body, { admission: () => { throw Error('sealed'); } })).status, 503);
  assert.equal(fs.readFileSync(push.file, 'utf8'), before);
  assert.equal((await route(push, '/api/push/receipt', body)).value.state, 'acknowledged');
});

test('legacy latest never discloses personalized content or navigation', async t => {
  const { push } = fixture(t); await enqueue(push);
  const response = await route(push, '/api/push/latest');
  assert.deepEqual(response, { status: 200, value: { note: { id: 'termcontrol', title: 'TermControl', body: 'A bot has something for you.', url: '/' } } });
});

for (const fault of ['missing', 'corrupt']) test(`${fault} pickup storage is held and never recreated`, async t => {
  const { push } = fixture(t); const plan = await enqueue(push), input = identity(plan);
  if (fault === 'missing') fs.unlinkSync(push.file); else fs.writeFileSync(push.file, '{');
  const before = fs.existsSync(push.file) ? fs.readFileSync(push.file, 'utf8') : null;
  for (const operation of ['pending', 'claim', 'receipt']) assert.equal((await route(push, `/api/push/${operation}`, { ...input, claimId: 'saved-claim', kind: 'observed-present' })).status, 503);
  assert.equal(fs.existsSync(push.file) ? fs.readFileSync(push.file, 'utf8') : null, before);
});

test('two independent processes obtain only one durable presentation grant', async t => {
  const { dir, push, posts } = fixture(t), plan = await enqueue(push);
  fs.writeFileSync(path.join(dir, 'claim-input.json'), JSON.stringify({ owner, input: identity(plan) }));
  const worker = fileURLToPath(new URL('./fixtures/push-pickup-claim-worker.mjs', import.meta.url));
  const launch = () => new Promise((resolve, reject) => {
    const spec = privateProcessSpec(process.execPath, [worker, dir], { root: dir, env: privateProcessEnvironment(dir) });
    const child = spawn(spec.command, spec.args, { ...spec.options, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', bytes => { stdout += bytes; }); child.stderr.on('data', bytes => { stderr += bytes; });
    child.on('error', reject); child.on('exit', code => code === 0 ? resolve(JSON.parse(stdout)) : reject(Error(stderr || `private claim exited ${code}`)));
  });
  const replies = await Promise.all([launch(), launch()]);
  assert.deepEqual(replies.map(row => row.state).sort(), ['granted', 'uncertain']);
  assert.equal(replies[0].claimId, replies[1].claimId);
  assert.equal(push.read().queue[0].presentations.length, 1); assert.equal(posts.length, 1);
});

test('upgrading a legacy registration preserves its saved plan and pending automatic transport identity', async t => {
  const { dir, push, posts } = fixture(t, { legacy: true });
  const plan = push.prepare(note, { key: 'old-v1-plan' }); push.enqueueOnce(plan);
  const snapshot = JSON.stringify(plan), recipient = plan.recipients[0];
  const reference = { transport: 'web-push-v1', source_id: `push:${plan.id}`, pane_id: `subscription:${recipient.id}`,
    store_id: plan.storeId, plan_digest: plan.digest, recipient_digest: digest(recipient) };
  const operationsDir = path.join(dir, 'automatic');
  const before = createAutomaticActionBarrier({ operationsDir, env: {} });
  assert.throws(() => before.delivery(reference, () => { throw Error('interrupted before transport'); }), /interrupted/);
  const pending = fs.readdirSync(operationsDir).find(name => name.endsWith('.pending.json'));
  assert.ok(pending); const marker = fs.readFileSync(path.join(operationsDir, pending), 'utf8');
  push.subscribe({ endpoint }, { ownerId: owner, pickupVersion: 1 });
  assert.equal(fs.readFileSync(path.join(operationsDir, pending), 'utf8'), marker);
  assert.equal(JSON.stringify(plan), snapshot); assert.equal(push.read().queue[0].digest, plan.digest);
  assert.equal(resolvePushDelivery({ reference }, push.file), false);
  push.automatic = createAutomaticActionBarrier({ operationsDir, env: {}, settleDelivery: operation => resolvePushDelivery(operation, push.file) });
  await push.dispatchPending(); await push.dispatchPending();
  assert.equal(posts.length, 1); assert.match(resolvePushDelivery({ reference }, push.file), /^push-provider-accepted:/);
  assert.equal(JSON.stringify(plan), snapshot); assert.equal(push.pending(owner, { endpoint }).items.length, 0);
  assert.equal(push.pending(owner, { endpoint }).legacyUnknown, 1, 'historical display remains unknown rather than replayed');
});
