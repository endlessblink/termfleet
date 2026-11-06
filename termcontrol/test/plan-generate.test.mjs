// S2.34 (Noam R-23033/R-23077): MASTER_PLAN.md is GENERATED from the task database plus the reviewed carried entries: a clean table, no journal, no junk titles.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../bridge/task-store.mjs';
import { importTasksMd } from '../bridge/task-door.mjs';
import { renderMasterPlan, parseTable } from '../../scripts/lib/plan-generate.mjs';
const db = () => openStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tf-pg-')), 't.db'));
const TASKS = '# Tasks\n\n## Slice 2 — all bots\n- [ ] S2.1 (PROGRESS 1 Nov: long note that must not be the title) Show the real finish row in his chat. More detail follows here.\n- [x] S2.2 Build the alarm.\n\n## Later — engine\n- [ ] 1.1 Old numbered thing\n';
test('the master plan is a clean table: real titles (never P1/P2), real statuses, carried entries marked, nothing from the journal', () => {
  const d = db(); importTasksMd(d, TASKS);
  const md = renderMasterPlan(d, { carried: [{ id: 'TF-WP-01', title: 'Adapter to the shared queue', class: 'LIVE', reason: 'live read-back open' }], now: '2026-11-02' });
  const rows = parseTable(md);
  assert.equal(rows.length, 4);
  assert.equal(rows.find((r) => r.id === 'S2-1').task, 'Show the real finish row in his chat.');
  assert.equal(rows.find((r) => r.id === 'S2-1').status, 'Planned'); assert.equal(rows.find((r) => r.id === 'S2-2').status, 'Review');
  assert.ok(rows.every((r) => !/^P\d$/.test(r.task) && r.task.length > 5));
  assert.equal(rows.find((r) => r.source === 'TF-WP-01').lane, 'Carried from the old plan');
  assert.match(md, /generated/i); assert.doesNotMatch(md, /TC-019/);
});
test('generating twice gives the same text', () => {
  const d = db(); importTasksMd(d, TASKS);
  assert.equal(renderMasterPlan(d, { carried: [], now: '2026-11-02' }), renderMasterPlan(d, { carried: [], now: '2026-11-02' }));
});
test('every id on the board is shaped LETTERS-NUMBER so the board can read it, and ids are unique', () => {
  const d = db(); importTasksMd(d, TASKS);
  const rows = parseTable(renderMasterPlan(d, { carried: [{ id: 'TF-WP-01', title: 'a', class: 'LIVE', reason: 'r' }, { id: '(TC-078..TC-085+)', title: 'b', class: 'UNSURE', reason: 'r' }, { id: 'carried', title: 'c', class: 'LIVE', reason: 'r' }], now: 'x' }));
  assert.ok(rows.every((r) => /^[A-Z][A-Z0-9]*-\d+$/.test(r.id)), rows.map((r) => r.id).join(','));
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
});
test('task order: a DEPENDS ON note becomes the Deps cell in board ids, unknown ids are dropped, no note means "-"', async () => {
  const { depsOf } = await import('../../scripts/lib/plan-generate.mjs');
  const known = new Set(['S2-25', 'S2-35', 'S2-31']);
  assert.equal(depsOf(['DEPENDS ON S2.35, S2.31'], known), 'S2-35, S2-31');
  assert.equal(depsOf(['DEPENDS ON S2.35, S9.99, S2.35'], known), 'S2-35');
  assert.equal(depsOf(['RELIABILITY PATH 2/6: durable event log'], known), '-');
  assert.equal(depsOf([], known), '-');
});
test('lane: a LANE note moves a task to its own lane; without one the section lane stays', async () => {
  const { laneOf } = await import('../../scripts/lib/plan-generate.mjs');
  assert.equal(laneOf(['LANE Reliability path'], 'Slice 2'), 'Reliability path');
  assert.equal(laneOf(['RELIABILITY PATH 1/6: x'], 'Slice 2'), 'Slice 2');
  assert.equal(laneOf([], 'Slice 2'), 'Slice 2');
});
test('delivery lines: a LANE-note lane becomes a block Watchpost reads, ordered by its DEPENDS ON chain; no named lane means no block', async () => {
  const { deliveryLinesBlock } = await import('../../scripts/lib/plan-generate.mjs');
  const e = (id, deps) => ({ id, lane: 'Reliability path', named: true, deps });
  const text = deliveryLinesBlock([e('S2-25', ['S2-35', 'S2-31']), e('S2-35', []), e('S2-31', []), { id: 'S2-1', lane: '', named: false, deps: [] }]).join('\n');
  assert.match(text, /### Delivery Lines/);
  assert.match(text, /1\. \*\*LINE A - Reliability path\*\*/);
  assert.match(text, /Sequence: S2-35, S2-31, S2-25/);
  assert.doesNotMatch(text, /S2-1\b/);
  assert.deepEqual(deliveryLinesBlock([{ id: 'S2-1', lane: '', named: false, deps: [] }]), []);
});
test('notes are corrected by later notes: the last DEPENDS ON replaces earlier ones ("-" clears) and the last LANE wins', async () => {
  const { depsOf, laneOf } = await import('../../scripts/lib/plan-generate.mjs');
  const known = new Set(['S2-35', 'S2-31']);
  assert.equal(depsOf(['DEPENDS ON S2.35', 'DEPENDS ON -'], known), '-');
  assert.equal(depsOf(['DEPENDS ON S2.35', 'DEPENDS ON S2.31'], known), 'S2-31');
  assert.equal(laneOf(['LANE Old', 'LANE New'], 'Slice 2'), 'New');
});
