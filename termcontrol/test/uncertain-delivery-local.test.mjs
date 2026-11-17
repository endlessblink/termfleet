import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createAutomaticActionBarrier } from '../bridge/automation-pause.mjs';

const ref = { source_id: 'routine:1', pane_id: 'bot:one', provider: 'claude', session_id: 's1' };
const mod = new URL('../bridge/automation-pause.mjs', import.meta.url).href;
const temp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-s235-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
// A bridge restart in the middle of a held delivery: the child dies with the delivery still pending.
const cutDelivery = (dir) => {
  const script = `import {createAutomaticActionBarrier} from ${JSON.stringify(mod)};const b=createAutomaticActionBarrier({operationsDir:process.argv[1],env:{}});b.delivery(${JSON.stringify(ref)},()=>new Promise(()=>{}));process.exit(0);`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script, dir], { encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
};

test('a restart that cuts a delivery never pauses automation (S2.35 proof)', async (t) => {
  const dir = temp(t); cutDelivery(dir);
  const b = createAutomaticActionBarrier({ operationsDir: dir, env: {} });
  assert.equal(b.paused, false, 'automation is not paused');
  assert.equal(b.guard(() => 'other work runs')(), 'other work runs');
  assert.equal((await b.delivery({ ...ref, source_id: 'routine:2' }, () => ({ received: true, receipt: 'r2' }))).received, true);
});

test('only the same item is blocked, and it is never replayed', async (t) => {
  const dir = temp(t); cutDelivery(dir);
  const b = createAutomaticActionBarrier({ operationsDir: dir, env: {} });
  let writes = 0;
  assert.equal((await b.delivery(ref, () => { writes++; return { received: true, receipt: 'x' }; })).notSent, true);
  assert.equal(writes, 0);
  const other = await b.delivery({ ...ref, source_id: 'routine:2' }, () => { writes++; return { received: true, receipt: 'x2' }; });
  assert.equal(writes, 1); assert.equal(other.received, true);
});

test('the receiver\'s own record settles the interrupted delivery by itself, without replay', (t) => {
  const dir = temp(t); cutDelivery(dir);
  let asked = 0;
  const b = createAutomaticActionBarrier({ operationsDir: dir, env: {}, settleDelivery: (row) => { asked++; assert.equal(row.reference.source_id, 'routine:1'); return 'bot-message:found'; } });
  assert.equal(asked, 1);
  assert.equal(b.status().retained.length, 0);
  assert.equal(b.status().deliveries[0].state, 'settled');
  assert.ok(fs.readdirSync(dir).every((n) => n.endsWith('.receipt.json')), 'pending file replaced by a receipt');
  const again = createAutomaticActionBarrier({ operationsDir: dir, env: {} });
  assert.equal(again.status().deliveries[0].state, 'settled');
});

test('absent at the receiver is recorded as not delivered, not replayed', (t) => {
  const dir = temp(t); cutDelivery(dir);
  const b = createAutomaticActionBarrier({ operationsDir: dir, env: {}, settleDelivery: () => false });
  assert.equal(b.status().deliveries[0].state, 'failed-before-effect');
  assert.equal(b.status().deliveries[0].outcome, 'absent-at-receiver');
  assert.equal(b.status().retained.length, 0);
});

test('a non-delivery interrupted operation is local too: it refuses only the same label and reference', (t) => {
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'a1.pending.json'), JSON.stringify({ version: 1, id: 'a1', label: 'some-mutation', reference: null, at: 1 }));
  const b = createAutomaticActionBarrier({ operationsDir: dir, env: {} });
  assert.equal(b.paused, false);
  assert.equal(b.status().retained.length, 1);
  assert.equal(b.run(() => 'ran', { label: 'another-mutation' }), 'ran');
  assert.equal(b.run(() => 'ran', { label: 'some-mutation', reference: { pane_id: 'p2' } }), 'ran', 'same label, another item');
  assert.equal(b.run(() => assert.fail('never repeated'), { label: 'some-mutation' }).notSent, true);
  assert.equal(b.delivery(ref, () => ({ received: true, receipt: 'r' })).receipt, 'r', 'a delivery is not held by it');
});

for (const failure of ['uncertain-result', 'missing-receipt', 'throw', 'reject']) {
  test(`a running delivery stays local after ${failure}, before and after restart`, async (t) => {
    const dir = temp(t), b = createAutomaticActionBarrier({ operationsDir: dir, env: {} });
    let effects = 0;
    const action = () => {
      effects++;
      if (failure === 'throw') throw Error('effect outcome unknown');
      if (failure === 'reject') return Promise.reject(Error('effect outcome unknown'));
      return failure === 'uncertain-result' ? { uncertain: true } : { received: true };
    };
    if (failure === 'throw' || failure === 'reject') await assert.rejects(async () => b.delivery(ref, action));
    else await b.delivery(ref, action);
    const names = fs.readdirSync(dir);
    assert.equal(names.length, 1);
    const pending = path.join(dir, names[0]), bytes = fs.readFileSync(pending);
    assert.equal(JSON.parse(bytes).state, 'uncertain');
    for (const barrier of [b, createAutomaticActionBarrier({ operationsDir: dir, env: {} })]) {
      assert.equal(barrier.paused, false, 'unknown delivery must not become an unrelated global hold');
      assert.equal(barrier.status().deliveries[0].state, 'uncertain');
      assert.equal(barrier.delivery(ref, () => { effects++; }).notSent, true, 'same item stays fenced');
      assert.deepEqual(fs.readFileSync(pending), bytes, 'no settlement or replay of uncertain intent');
      assert.equal(barrier.guard(() => 'unrelated follow-up')(), 'unrelated follow-up');
      const other = await barrier.delivery({ ...ref, source_id: `other:${barrier === b ? 'live' : 'restart'}` },
        () => ({ received: true, receipt: 'separate-receiver-record' }));
      assert.equal(other.received, true);
    }
    assert.equal(effects, 1, 'unknown action ran once only');
  });
}
