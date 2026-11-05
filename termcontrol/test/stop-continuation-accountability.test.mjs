import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { captureMessage, record, loadLedger, accountPartialStop } from '../bridge/requirements.mjs';
import { hook } from '../../scripts/termfleet-asks.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stop-accountability-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const [item] = captureMessage({ text: 'Repair private customer detail', source: 'bot:123456abcdef', project: 'test' }, { dir });
  const assign = (pane, delivery, at = 100) => record([{ v: 1, e: 'assign', id: item.id, pane, delivery, at }], { dir });
  const status = (value = 'partial', at = 101) => record([{ v: 1, e: 'status', id: item.id, status: value, open: ['private blocker detail'], note: 'private status detail', at }], { dir });
  assign('pane-a', 'delivery-a'); status();
  const stop = (active = false, extra = {}) => hook({ hook_event_name: 'Stop', session_id: 'session-a', last_assistant_message: 'Partial. A follow is set; approval was closed.', stop_hook_active: active }, {
    readLines: () => [], env: { TERMFLEET_REQ_DIR: dir, TERMFLEET_PANE_ID: 'pane-a', ...extra },
  });
  const obligations = () => loadLedger({ dir }).stopObligations || [];
  return { dir, item, assign, status, stop, obligations };
}

test('partial latest assignment blocks once and leaves a durable content-free obligation on repeated Stop', (t) => {
  const f = fixture(t);
  const lockFile=path.join(f.dir,'ledger.jsonl.mutation.lock'),initialLock=fs.lstatSync(lockFile);
  assert.equal(f.stop()?.decision, 'block');
  assert.equal(f.stop(true), null, 'the one-reminder anti-loop escape remains');
  assert.equal(f.stop(true), null);
  assert.equal(f.obligations().length, 1);
  const obligation = f.obligations()[0];
  assert.equal(obligation.pane, 'pane-a');
  assert.equal(obligation.session, 'session-a');
  assert.equal(obligation.disposition, 'unresolved');
  assert.equal(obligation.authority, undefined);
  assert.doesNotMatch(JSON.stringify(obligation), /private|follow is set|approval was closed/);
  const persisted = fs.readFileSync(path.join(f.dir, 'ledger.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(persisted.filter((e) => e.e === 'unfinished-stop'), [obligation], 'the obligation is appended durably, not only cached');
  assert.deepEqual(fs.readdirSync(f.dir).sort(), ['ledger.jsonl','ledger.jsonl.mutation.lock'], 'only the ledger and its durable source lock exist; no notification, delivery or operation queue is created');
  const lock=fs.lstatSync(lockFile);
  assert.equal(lock.isFile()&&!lock.isSymbolicLink(),true,'the source lock is a regular inode');
  assert.equal(lock.uid,process.getuid());assert.equal(lock.nlink,1);assert.equal(lock.mode&0o777,0o600);
  assert.equal(lock.size,0,'the lock carries no queue or private message content');
  assert.deepEqual([lock.dev,lock.ino],[initialLock.dev,initialLock.ino],'repeated Stop never replaces the lock inode');
  assert.equal(loadLedger({ dir: f.dir }).items.get(f.item.id).status, 'partial');
});

test('Stop accounts for debt even when invoked first with stop_hook_active, without another reminder', (t) => {
  const f = fixture(t);
  assert.equal(f.stop(true), null);
  assert.equal(f.obligations().length, 1);
});

test('historical assignments and absent delivery identities cannot claim the current assignment', (t) => {
  const f = fixture(t);
  f.assign('pane-b', 'delivery-b', 102); f.status('partial', 103);
  assert.equal(f.stop(), null);
  assert.equal(f.obligations().length, 0);
  f.assign('pane-a', null, 104); f.status('partial', 105);
  assert.equal(f.stop(), null);
  assert.equal(f.obligations().length, 0);
});

test('new assignment or changed partial disposition gets separate accountability; waiting and resolved work do not', (t) => {
  const f = fixture(t);
  f.stop(true);
  f.status('partial', 102); f.stop(true);
  f.assign('pane-a', 'delivery-c', 103); f.status('partial', 104); f.stop(true);
  assert.equal(f.obligations().length, 3);
  f.status('waiting', 105); assert.equal(f.stop(), null);
  f.status('answered', 106); assert.equal(f.stop(), null);
  assert.equal(f.obligations().length, 3);
});

test('disabled tracking has no new ledger effects', (t) => {
  const f = fixture(t);
  assert.equal(f.stop(true, { TERMFLEET_REQUIREMENTS: 'off' }), null);
  assert.equal(f.obligations().length, 0);
});

test('missing pane/session identity cannot manufacture assignment accountability', (t) => {
  const f = fixture(t);
  assert.deepEqual(accountPartialStop({ pane: 'pane-a' }, { dir: f.dir }), []);
  assert.deepEqual(accountPartialStop({ session: 'session-a' }, { dir: f.dir }), []);
  assert.equal(f.obligations().length, 0);
});

test('a failed durable append does not report successful accountability', (t) => {
  const f = fixture(t);
  const invalidDir = path.join(f.dir, 'not-a-directory');
  fs.writeFileSync(invalidDir, 'occupied');
  assert.throws(() => accountPartialStop({ pane: 'pane-a', session: 'session-a' }, { dir: invalidDir }), { code: 'EEXIST' });
  assert.equal(f.obligations().length, 0);
});

test('real hook refuses first Stop on accounting storage failure instead of swallowing all Stop protections', (t) => {
  const f = fixture(t);
  const invalidDir = path.join(f.dir, 'not-a-directory');
  fs.writeFileSync(invalidDir, 'occupied');
  const invoke = (active) => {
    const result = spawnSync(process.execPath, [new URL('../../scripts/termfleet-asks.mjs', import.meta.url).pathname, '--hook'], {
      encoding: 'utf8', input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'session-a',
        last_assistant_message: 'I will run the next check.', stop_hook_active: active }),
      env: { ...process.env, TERMFLEET_ASKS: 'on', TERMFLEET_REQUIREMENTS: 'on',
        TERMFLEET_REQ_DIR: invalidDir, TERMFLEET_PANE_ID: 'pane-a' },
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim() ? JSON.parse(result.stdout) : null;
  };
  const first = invoke(false);
  assert.equal(first?.decision, 'block', 'outer CLI catch must not turn accounting failure into permission to stop');
  assert.match(first.reason, /retain.*accountability|accountability.*retain/i);
  assert.match(first.reason, /Do not retry denied actions/);
  assert.equal(invoke(true), null, 'failed accounting cannot introduce an endless reminder loop');
});
