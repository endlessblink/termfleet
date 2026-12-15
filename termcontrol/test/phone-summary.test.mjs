// Design ג (Noam, 15 Dec 2026): one summary notification that updates in place; stops stay separate.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { phoneWords } from '../bridge/phone-words.mjs';

function worker(grants) {
  const shown = new Map(), calls = [], listeners = {};
  const registration = {
    pushManager: { getSubscription: async () => ({ endpoint: 'https://fcm.googleapis.com/x' }) },
    getNotifications: async ({ tag }) => (shown.has(tag) ? [shown.get(tag)] : []),
    showNotification: async (title, options) => {
      calls.push({ title, ...options });
      shown.set(options.tag, { tag: options.tag, title, ...options, close: () => shown.delete(options.tag) });
    },
  };
  const queue = [...grants];
  const fetch = async (url, { body }) => {
    const input = JSON.parse(body);
    const route = url.split('/').pop();
    let value = { ok: true };
    if (route === 'pending') value = { version: 1, items: queue.length ? [{ state: 'pending', ...queue[0].identity }] : [], next: null };
    if (route === 'claim') { const next = queue.shift(); value = { state: 'granted', ...next.identity, note: next.note }; }
    return { ok: true, json: async () => value, input };
  };
  const self = { registration, addEventListener: (name, fn) => { listeners[name] = fn; }, clients: { matchAll: async () => [], claim: async () => {} }, location: { origin: 'https://x' } };
  vm.runInNewContext(fs.readFileSync(new URL('../app/sw.js', import.meta.url), 'utf8'), { self, fetch, setTimeout, clearTimeout, AbortController, Promise, Error, JSON, Object, Array, String, URL, Response, Request: class {}, caches: {} });
  const wake = async () => { let done; listeners.push({ waitUntil: (p) => { done = p; } }); await done; };
  const message = async (data) => { let done; listeners.message({ data, waitUntil: (p) => { done = p; }, ports: [] }); await done; };
  return { shown, calls, wake, message };
}
let n = 0;
const grant = (note) => ({ identity: { storeId: 's', noticeId: `n${++n}`, planDigest: 'd', recipientId: 'r', epoch: 'e', claimId: `c${n}` }, note: { url: note.url, ...phoneWords(note) } });

test('waits and answers fold into one summary; only a new wait rings', async () => {
  const w = worker([
    grant({ title: 'בוט הסיפורים', body: 'איזו גרסה של כפולה 4?', url: '/#bot:story', ask: true }),
    grant({ title: 'termfleet is waiting for you', body: 'מחכה לאישור להתחיל\nAnswer it', url: '/#p1' }),
    grant({ title: 'בוט הספר', body: 'עמוד 3 מוכן', url: '/#bot:book' }),
  ]);
  await w.wake(); await w.wake(); await w.wake();
  assert.equal(w.shown.size, 1, 'one notification on the phone');
  const summary = w.shown.get('termfleet-summary');
  assert.equal(summary.title, '2 דברים מחכים לך');
  assert.equal(summary.body, 'בוט הסיפורים מחכה לך\nטרמינל termfleet מחכה לך\nבוט הספר ענה');
  assert.deepEqual(w.calls.map((c) => c.silent), [false, false, true], 'the answer updates the summary quietly');
  assert.ok(w.calls.every((c) => c.icon === undefined), 'no second ship icon');
  await w.message({ type: 'summary-seen', url: '/#bot:story' });
  assert.equal(w.shown.get('termfleet-summary').title, 'טרמינל termfleet מחכה לך', 'an opened chat leaves the summary');
});

test('a stop is its own loud notification and housekeeping never reaches the phone', async () => {
  assert.equal(phoneWords({ title: 'TermControl: the plan file was edited by hand' }), null);
  assert.equal(phoneWords({ title: 'TermFleet found something', body: 'x' }), null);
  const w = worker([grant({ title: 'TermControl: a delivery was cut off and never confirmed', body: '5 delivery(ies) (first 3f63e229)' })]);
  await w.wake();
  const [only] = [...w.shown.values()];
  assert.notEqual(only.tag, 'termfleet-summary');
  assert.equal(only.title, 'הודעה לא נמסרה עד הסוף');
  assert.equal(only.renotify, true);
  assert.doesNotMatch(`${only.title} ${only.body}`, /[0-9a-f]{8}|delivery|TermControl/);
});
