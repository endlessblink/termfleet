import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAutomaticActionBarrier } from '../bridge/automation-pause.mjs';

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-barrier-'));
const mark = (d, row) => fs.writeFileSync(path.join(d, `${row.id}.pending.json`), JSON.stringify({ version: 1, ...row }));

test('an anonymous interrupted operation remains unknown across restart', t => {
  const d = dir();
  t.after(()=>fs.rmSync(d,{recursive:true,force:true}));
  mark(d, { id: '37a55f67-ceaa-4418-86f3-d443bbfbbfe7', label: 'automatic operation', reference: null, at: 1 });
  const marker=path.join(d,fs.readdirSync(d)[0]),before=fs.readFileSync(marker);
  const barrier = createAutomaticActionBarrier({ operationsDir: d, file: null });
  assert.equal(barrier.status().paused, false, 'unknown work pauses nothing else');
  assert.equal(barrier.status().retained.length,1);
  assert.equal(barrier.guard(()=>assert.fail('unknown work must not be replayed'))().notSent,true);
  assert.equal(barrier.guard(()=>'ran',{label:'named work'})(),'ran');
  assert.deepEqual(fs.readFileSync(marker),before);
});
test('an interrupted operation that names itself (a label or a reference) is retained and refuses only that same label and reference', () => {
  const e = dir();
  mark(e, { id: 'cccccccc-ceaa-4418-86f3-d443bbfbbfe7', label: 'routine-poll', reference: null, at: 1 });
  const labelled = createAutomaticActionBarrier({ operationsDir: e, file: null });
  assert.equal(labelled.status().paused, false); assert.equal(labelled.status().retained.length, 1);
  assert.equal(labelled.run(() => assert.fail('never repeated'), { label: 'routine-poll' }).notSent, true);
  assert.equal(labelled.run(() => 'ran', { label: 'routine-poll', reference: { kind: 'x', id: 'y' } }), 'ran');
  const d = dir();
  mark(d, { id: 'aaaaaaaa-ceaa-4418-86f3-d443bbfbbfe7', label: 'automatic operation', reference: { kind: 'x', id: 'y' }, at: 1 });
  const referenced = createAutomaticActionBarrier({ operationsDir: d, file: null });
  assert.equal(referenced.status().paused, false); assert.equal(referenced.status().retained.length, 1);
  assert.equal(referenced.run(() => assert.fail('never repeated'), { reference: { id: 'y', kind: 'x' } }).notSent, true, 'key order does not matter');
  assert.equal(referenced.run(() => 'ran', { reference: { kind: 'x', id: 'z' } }), 'ran');
  assert.equal(referenced.run(() => 'ran'), 'ran');
});
test('an old uncertain delivery is retained but never pauses unrelated work', () => {
  const d = dir();
  mark(d, { id: 'bbbbbbbb-ceaa-4418-86f3-d443bbfbbfe7', label: 'automatic delivery', kind: 'delivery', state: 'uncertain', reference: { kind: 'held', source_id: 's' }, at: 1, receipt: null });
  const s = createAutomaticActionBarrier({ operationsDir: d, file: null }).status();
  assert.equal(s.retained.length, 1);
});
