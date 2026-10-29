import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionAdmissionClient } from './session-admission.mjs';

const authorityId = '00000000-0000-4000-8000-000000000001';
const runtimeRunId = '00000000-0000-4000-8000-000000000002';
const reservationId = '00000000-0000-4000-8000-000000000003';
const base = { version: 1, authorityId, runtimeRunId, id: 'terminal-fixture', revision: '9007199254740993', pending: 0, inflight: 0, state: 'snapshot', automaticCloseEnabled: false };
const reply = receipt => ({ type: 'sessionAdmission', receipt });

test('snapshot keeps exact decimal revision and never enables close', async () => {
  const requests = [];
  const client = createSessionAdmissionClient(async request => { requests.push(request); return reply(base); });
  const snapshot = await client.snapshot(base.id);
  assert.equal(snapshot.revision, '9007199254740993');
  assert.deepEqual(requests, [{ type: 'sessionAdmissionSnapshot', version: 1, id: base.id }]);
  assert.equal(Object.hasOwn(client, 'close'), false);
  assert.ok(Object.isFrozen(snapshot));
});

test('reserve and settle preserve exact binding and historical settled replay', async () => {
  const requests = [];
  const settled = { ...base, revision: '9007199254740995', state: 'settled', workId: 'work-1', reservationId };
  const client = createSessionAdmissionClient(async request => { requests.push(request); return reply(settled); });
  assert.deepEqual(await client.reserve(base, 'work-1'), settled);
  assert.deepEqual(await client.settle(settled), settled);
  assert.deepEqual(requests, [
    { type: 'reserveSessionWork', version: 1, id: base.id, authorityId, runtimeRunId, workId: 'work-1' },
    { type: 'settleSessionWork', version: 1, id: base.id, authorityId, runtimeRunId, workId: 'work-1', reservationId },
  ]);
});

test('historical reserve receipt never substitutes for fresh snapshot', async () => {
  let calls = 0;
  const historical = { ...base, revision: '3', pending: 1, state: 'reserved', workId: 'work-1', reservationId };
  const current = { ...base, revision: '12', pending: 2, inflight: 1 };
  const client = createSessionAdmissionClient(async () => reply(++calls === 1 ? historical : current));
  assert.equal((await client.reserve(base, 'work-1')).revision, '3');
  assert.equal((await client.snapshot(base.id)).revision, '12');
  assert.equal(calls, 2);
});

test('old daemon and explicit errors fail without downgrade, retry or side effect', async () => {
  for (const response of [{ ok: true }, { type: 'error', message: 'admission_disabled' }, null]) {
    let calls = 0;
    const client = createSessionAdmissionClient(async () => { calls++; return response; });
    await assert.rejects(client.snapshot(base.id), /admission_(unavailable|disabled)/);
    assert.equal(calls, 1);
  }
});

test('wrong identity, unsafe counters, noncanonical revision and capability drift reject', async () => {
  for (const change of [{ id: 'other' }, { version: 2 }, { authorityId: '' }, { runtimeRunId: '' }, { revision: 1 }, { revision: '01' }, { revision: '18446744073709551616' }, { pending: -1 }, { inflight: Number.MAX_SAFE_INTEGER + 1 }, { state: 'closed' }, { automaticCloseEnabled: true }]) {
    const client = createSessionAdmissionClient(async () => reply({ ...base, ...change }));
    await assert.rejects(client.snapshot(base.id), /admission_invalid_receipt/);
  }
  for (const change of [{ authorityId: '00000000-0000-4000-8000-000000000099' }, { runtimeRunId: '00000000-0000-4000-8000-000000000099' }, { workId: 'different' }, { reservationId: '' }]) {
    const client = createSessionAdmissionClient(async () => reply({ ...base, state: 'reserved', workId: 'work-1', reservationId, ...change }));
    await assert.rejects(client.reserve(base, 'work-1'), /admission_invalid_receipt/);
  }
});

test('invalid inputs and unknown transport never admit work', async () => {
  let calls = 0;
  const client = createSessionAdmissionClient(async () => { calls++; throw Error('offline'); });
  for (const workId of ['', ' ', 'x'.repeat(129), '\n']) await assert.rejects(client.reserve(base, workId), /admission_invalid/);
  await assert.rejects(client.settle(base), /admission_invalid/);
  assert.equal(calls, 0);
  await assert.rejects(client.snapshot(base.id), /admission_unavailable/);
  assert.equal(calls, 1);
});
