// Design ג (Noam, 15 Dec 2026), checked with only what the live bridge already has, so it fails there by assertion:
// a bot's answer reaches the phone as a quiet Hebrew line of one summary, housekeeping never reaches the phone,
// and the service worker draws that summary under one tag that updates in place.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Push } from '../bridge/push.mjs';

const endpoint = 'https://push.invalid/summary-live';
function fixture(t) {
  const dir = fs.mkdtempSync('/tmp/tf-summary-live-'), posts = [];
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const push = new Push({ dir, now: () => 1_000_000, fetchImpl: async url => { posts.push(url); return { ok: true, status: 201 }; } });
  push.subscribe({ endpoint }, { ownerId: 'private-owner', pickupVersion: 1 });
  return { push, posts };
}

test('a bot answer reaches the phone as a quiet Hebrew summary line', t => {
  const { push } = fixture(t);
  const plan = push.prepare({ title: 'Coach', body: 'Done for today', url: '/#bot:coach' }, { key: 'summary-live-a' });
  assert.equal(plan.kind, 'finished');
  assert.equal(plan.title, 'Coach ענה');
  assert.equal(plan.body, 'Done for today');
});

test('a housekeeping notice never reaches the phone', async t => {
  const { push, posts } = fixture(t);
  const result = await push.notify({ title: 'TermControl: bot browsers are building up', body: 'internal', url: '/' });
  assert.equal(result.reason, 'housekeeping');
  assert.equal(posts.length, 0);
});

test('the phone worker draws one summary notification that updates in place', () => {
  const sw = fs.readFileSync(new URL('../app/sw.js', import.meta.url), 'utf8');
  assert.match(sw, /'termfleet-summary'/);
  assert.match(sw, /TermFleet לא זמין כרגע/);
});
