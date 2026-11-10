import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCompletionObservation } from '../bridge/completion-observation.mjs';

function fixture(t, { rows = [], chat, enrollment, store = true, query = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-obs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const identity = { botId: 'b1', paneId: 'p1', incarnation: 'i', provider: 'codex', sessionId: 's', turnId: 't1', kind: 'completion' };
  const bot = { id: 'b1', generationId: 'g1', helperEnrollments: { k: enrollment ?? { source: 'src', cursor: 5, activeTurn: null, lastResult: { turnId: 't1', blocked: false } } } };
  const rowsNow = rows.map((r) => ({ created_at: new Date(Date.now()).toISOString(), ...r }));
  const bots = { read: () => bot, folder: () => dir, strictTaskChat: () => chat ?? [{ id: 'o1', role: 'operator', text: 'go', at: Date.now() - 5000 }],
    actionEvidence: store ? { queryActionEvidence: query ? (filters) => query(filters, rowsNow) : () => rowsNow } : null };
  const observe = createCompletionObservation({ bots, automatic: { status: () => ({ paused: false }), draining: false } });
  return { observe, event: { identity, enrollmentKey: 'k', state: 'observed' }, dir };
}
const kinds = (o) => Object.fromEntries(Object.entries(o.executionBlockers).map(([k, v]) => [k, v.state]));

test('with covered, empty evidence every blocker kind is clear', (t) => {
  const f = fixture(t); const o = f.observe('b1', f.event);
  assert.deepEqual(kinds(o), { questions: 'clear', denials: 'clear', deliveries: 'clear' });
  assert.equal(o.ownerMessageId, 'o1'); assert.equal(o.paused, false); assert.equal(o.activeTurn, null);
});
test('a refused tool since the owner message blocks', (t) => {
  const f = fixture(t, { rows: [{ kind: 'tool', state: 'failed', action_id: 'x1', result_code: 'tool_permission_declined' }] });
  assert.equal(kinds(f.observe('b1', f.event)).denials, 'blocked');
});
test('a message still waiting to reach an agent blocks; a received one does not', (t) => {
  const waiting = fixture(t, { rows: [{ kind: 'delivery', state: 'queued', action_id: 'd1' }] });
  assert.equal(kinds(waiting.observe('b1', waiting.event)).deliveries, 'blocked');
  const done = fixture(t, { rows: [{ kind: 'delivery', state: 'queued', action_id: 'd1' }, { kind: 'delivery', state: 'received', action_id: 'd1' }] });
  assert.equal(kinds(done.observe('b1', done.event)).deliveries, 'clear');
});
test('an unanswered question blocks', (t) => {
  const f = fixture(t, { chat: [{ id: 'o1', role: 'operator', text: 'go', at: 1 }, { id: 'q1', role: 'bot', question: { text: 'which?' }, at: 2 }] });
  assert.equal(kinds(f.observe('b1', f.event)).questions, 'blocked');
});
test('no evidence store, or a page that may miss older rows, stays unknown (never guessed clear)', (t) => {
  const none = fixture(t, { store: false });
  assert.deepEqual([kinds(none.observe('b1', none.event)).denials, kinds(none.observe('b1', none.event)).deliveries], ['unknown', 'unknown']);
  const rows = Array.from({ length: 100 }, (_, i) => ({ kind: 'tool', state: 'succeeded', action_id: `a${i}`, result_code: 'tool_returned_success' }));
  const full = fixture(t, { rows });
  assert.equal(kinds(full.observe('b1', full.event)).denials, 'unknown');
});
test('a helper that is still working, or newer than the reported result, gives no observation', (t) => {
  const active = fixture(t, { enrollment: { source: 's', cursor: 1, activeTurn: 'live', lastResult: { turnId: 't1', blocked: false } } });
  assert.equal(active.observe('b1', active.event), null);
  const newer = fixture(t, { enrollment: { source: 's', cursor: 1, activeTurn: null, lastResult: { turnId: 't2', blocked: false } } });
  assert.equal(newer.observe('b1', newer.event), null);
  const notCloseable = fixture(t, { enrollment: { source: 's', cursor: 1, activeTurn: null, lastResult: { turnId: 't1', blocked: true } } });
  assert.ok(notCloseable.observe('b1', notCloseable.event), 'a terminal that may not be closed can still be reported on');
});

// S2.24: 100 busy tool rows since the owner's message used to make coverage "unknown" for ever (real in-control bot: result held 69 hours).
test('a busy bot whose newest 100 rows are all tool successes still gets a full answer for deliveries and refusals', (t) => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ kind: 'tool', state: 'succeeded', action_id: `a${i}`, result_code: 'tool_returned_success' }));
  const honest = (f, all) => all.filter((r) => (f.kind == null || r.kind === f.kind) && (f.result_code == null || r.result_code === f.result_code)).slice(0, f.limit);
  const busy = fixture(t, { rows, query: honest });
  assert.deepEqual(kinds(busy.observe('b1', busy.event)), { questions: 'clear', denials: 'clear', deliveries: 'clear' });
  const refused = fixture(t, { rows: [...rows, { kind: 'tool', state: 'failed', action_id: 'x1', result_code: 'tool_permission_declined' }], query: honest });
  assert.equal(kinds(refused.observe('b1', refused.event)).denials, 'blocked', 'a refusal is still found among busy rows');
  const waiting = fixture(t, { rows: [...rows, { kind: 'delivery', state: 'queued', action_id: 'd9' }], query: honest });
  assert.equal(kinds(waiting.observe('b1', waiting.event)).deliveries, 'blocked');
});

// Freelance-desk 10 Nov: four finished results were held from 09:07 on because one message to a helper that never acknowledged it
// stayed queued for ever. A message stuck that long no longer hides finished work; a fresh one still does.
test('a message queued long ago no longer holds a finished result; a fresh one still does', (t) => {
  const old = new Date(Date.now() - 30 * 60_000).toISOString(), ownerLongAgo = [{ id: 'o1', role: 'operator', text: 'go', at: Date.now() - 40 * 60_000 }];
  const stale = fixture(t, { chat: ownerLongAgo, rows: [{ kind: 'delivery', state: 'queued', action_id: 'd-old', created_at: old }] });
  assert.equal(kinds(stale.observe('b1', stale.event)).deliveries, 'clear');
  const mixed = fixture(t, { chat: ownerLongAgo, rows: [{ kind: 'delivery', state: 'queued', action_id: 'd-old', created_at: old }, { kind: 'delivery', state: 'queued', action_id: 'd-new' }] });
  assert.equal(kinds(mixed.observe('b1', mixed.event)).deliveries, 'blocked', 'a message sent just now still holds it');
});
