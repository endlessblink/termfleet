import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDatabase, transaction } from '../database.mjs';
import { applyEntry, currentView } from '../record.mjs';
import { newId } from '../report.mjs';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'termcontrol-projection-'));
  const db = openDatabase(join(directory, 'record.sqlite'));
  const conversation = newId();
  db.prepare('INSERT INTO conversations(id,created) VALUES(?,?)').run(conversation, new Date().toISOString());
  const owner = { id: newId(), conversation, run: newId(), sender: 'owner', role: 'owner', token: newId() };
  db.prepare('INSERT INTO sources(id,conversation,run,sender,role,token) VALUES(?,?,?,?,?,?)').run(owner.id, conversation, owner.run, owner.sender, owner.role, owner.token);
  let sequence = 0;
  const add = (action, payload = {}, target) => {
    const state = target && db.prepare('SELECT state,revision FROM states WHERE entry=?').get(target);
    const envelope = { protocol: 1, ...owner, source: owner.id, id: newId(), sequence: ++sequence,
      action, payload, relatesTo: target, expected: state || (action === 'stop' ? { revision: db.prepare('SELECT revision FROM conversations WHERE id=?').get(conversation).revision } : null), created: new Date().toISOString() };
    applyEntry(db, envelope, action === 'legacy' ? { ...owner, role: 'importer' } : owner, () => { throw Error('no fixture attachments'); });
    return envelope.id;
  };
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  return { db, conversation, add, view: options => currentView(db, conversation, options) };
}

test('every history page shares current open items, request counts and activity from the whole conversation', t => {
  const f = fixture(t);
  const question = f.add('question', { text: 'An older question' });
  const request = f.add('request', { text: 'Owner-facing request', ownerVisible: true });
  const internal = f.add('request', { text: 'Internal wake' });
  const message = f.add('message', { text: 'Old active message' });
  f.add('state', { state: 'working', reason: 'Working on old message' }, message);
  const report = f.add('progress', { text: 'Step from outside the page', step: 2, total: 4 }, message);
  const claimed = f.add('request', { text: 'Claim needs proof', ownerVisible: true });
  f.add('state', { state: 'finished-claimed', reason: 'Claimed only' }, claimed);
  const finished = f.add('question', { text: 'Already answered' });
  f.add('answer', { text: 'yes' }, finished);
  for (let i = 0; i < 10; i++) {
    const id = f.add('message', { text: `Recent closed ${i}` });
    f.add('state', { state: 'closed', reason: 'Closed' }, id);
  }
  const latest = f.view({ limit: 2 }), older = f.view({ limit: 2, before: latest.nextBefore });
  assert.equal(latest.entries.length, 2);
  assert.ok(latest.entries.every(e => ![question, request, message, report].includes(e.id)));
  const { asOf: ignoredLatest, ...latestProjection } = latest.projection;
  const { asOf: ignoredOlder, ...olderProjection } = older.projection;
  assert.deepEqual(latestProjection, olderProjection);
  assert.deepEqual(latest.projection.openItems.map(e => e.id), [question, request, internal, message, claimed]);
  assert.deepEqual(latest.projection.counts, { open: 5, requests: 2, questions: 1, active: 3, waiting: 2 });
  assert.deepEqual(latest.projection.activity.active.map(e => e.id), [request, internal, message]);
  assert.equal(latest.projection.activity.latestReport.id, report);
  assert.equal(latest.projection.activity.latestReport.payload.text, 'Step from outside the page');
  assert.equal(latest.projection.openItems.find(e => e.id === request).position, 1);
  assert.equal(latest.projection.openItems.find(e => e.id === internal).position, 2);
  assert.equal(latest.projection.openItems.find(e => e.id === message).state, 'working');
  assert.deepEqual(latest.projection.activity.running.map(e => e.id), [message]);
  assert.deepEqual(latest.projection.activity.waiting.map(e => e.id), [request, internal]);
  assert.equal(latest.projection.viewVersion, latest.viewVersion);
  assert.equal(latest.projection.asOf, latest.asOf);
  f.add('dismiss', { reason: 'No longer needed' }, request);
  const dismissed = f.view({ limit: 1 });
  assert.equal(dismissed.projection.counts.requests, 1);
  assert.ok(!dismissed.projection.openItems.some(e => e.id === request));
  f.add('stop');
  const stopped = f.view({ limit: 1 });
  assert.equal(stopped.projection.activity.active.length, 0);
  assert.equal(stopped.projection.activity.latestReport, null);
  assert.equal(stopped.projection.counts.requests, 1);
  assert.equal(stopped.projection.openItems.find(e => e.id === message).state, 'held-after-stop');
});

test('imported requests keep their old authoritative view while unknown history never becomes live work', t => {
  const f = fixture(t), botId = '92e6640f5c55', at = 1700000000000;
  const legacy = (store, original) => f.add('legacy', { legacy: { store, original }, text: original.text ?? original.words ?? '' });
  transaction(f.db, () => {
    for (let n = 1; n <= 162; n++) {
      legacy('ledger', { v: 1, e: 'capture', id: `R-${n}`, n, words: `Exact imported request ${n}`, source: `bot:${botId}`, at, topics: [], part: 1, of: 1 });
      if (n > 160) legacy('ledger', { v: 1, e: 'status', id: `R-${n}`, status: 'done', at: at + 1 });
    }
    legacy('queued', { text: 'Original queued words', status: 'unsure' });
    for (let n = 0; n < 3500; n++) legacy('chat', { id: `old-${n}`, role: n % 2 ? 'bot' : 'operator', at, text: `Historical exact message ${n} ` + 'history '.repeat(40) });
    // The open questions come after the history: since 9 Nov (be729b0c) a plain typed owner message settles every choice question open before it.
    legacy('chat', { id: 'question', role: 'bot', text: 'Choose', at, question: { text: 'Which?', options: ['A', 'B'] } });
    legacy('chat', { id: 'terminal-question', role: 'terminal-ask', text: 'Original terminal question', at, settled: false });
  });
  const beforeHeap = process.memoryUsage().heapUsed, began = performance.now();
  const view = f.view({ limit: 60 });
  for (let n = 0; n < 50; n++) f.view({ limit: 60 });
  const elapsed = performance.now() - began, heapGrowth = process.memoryUsage().heapUsed - beforeHeap;
  t.diagnostic(`3,667 imported entries, first projection and 50 reads: ${elapsed.toFixed(1)}ms; heap growth: ${heapGrowth} bytes`);
  assert.ok(elapsed < 5000, `import projection reads took ${elapsed}ms`);
  assert.ok(heapGrowth < 48 * 1024 * 1024, `import projection heap grew ${heapGrowth}`);
  assert.equal(view.projection.imported.botId, botId);
  assert.equal(view.projection.imported.openRequests.length, 160);
  assert.equal(view.projection.imported.requests.length, 162);
  assert.equal(view.projection.imported.questions.length, 1);
  assert.equal(view.projection.imported.terminalQuestions.length, 1);
  assert.equal(view.projection.imported.queued[0].text, 'Original queued words');
  assert.deepEqual(view.projection.openItems, []);
  assert.deepEqual(view.projection.counts, { open: 163, requests: 160, questions: 2, active: 0, waiting: 0 });
  assert.equal(view.projection.activity.latestReport, null);
  const original = view.projection.imported;
  f.add('message', { text: 'New exact owner message' });
  assert.equal(f.view().projection.imported, original, 'new work reuses the immutable historical projection');
  legacy('ledger', { v: 1, e: 'status', id: 'R-1', status: 'done', at: at + 2 });
  assert.equal(f.view().projection.imported.openRequests.length, 159, 'new imported ledger events invalidate its projection');
});

test('a 3,600-item history keeps recent pages fast and bounded without reading closed message payloads', t => {
  const f = fixture(t);
  const question = f.add('question', { text: 'Older open question' });
  const text = 'Synthetic health-coach history '.repeat(400);
  transaction(f.db, () => {
    for (let i = 0; i < 1800; i++) {
      const id = f.add('message', { text: `${i}: ${text}` });
      f.add('state', { state: 'closed', reason: 'Finished' }, id);
    }
  });
  const heapBefore = process.memoryUsage().heapUsed, began = performance.now();
  let view;
  for (let i = 0; i < 50; i++) view = f.view({ limit: 60 });
  const elapsed = performance.now() - began, heapGrowth = process.memoryUsage().heapUsed - heapBefore;
  t.diagnostic(`50 recent-page reads: ${elapsed.toFixed(1)}ms; heap growth: ${heapGrowth} bytes; response: ${Buffer.byteLength(JSON.stringify(view))} bytes`);
  assert.ok(elapsed < 5000, `50 reads took ${elapsed}ms`);
  assert.ok(heapGrowth < 48 * 1024 * 1024, `unbounded heap growth: ${heapGrowth}`);
  assert.equal(view.entries.length, 60);
  assert.ok(Buffer.byteLength(JSON.stringify(view)) < 512 * 1024);
  assert.deepEqual(view.projection.openItems.map(e => e.id), [question]);
  assert.deepEqual(view.projection.counts, { open: 1, requests: 0, questions: 1, active: 0, waiting: 0 });
  assert.equal(view.projection.activity.latestReport, null);
  const older = f.view({ limit: 60, before: view.nextBefore });
  assert.equal(older.entries.length, 60);
  assert.ok(older.entries.at(-1).ordinal < view.entries[0].ordinal);
  assert.deepEqual(older.projection.openItems, view.projection.openItems);
});
