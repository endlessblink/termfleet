import test from 'node:test';
import assert from 'node:assert/strict';
import { usageAlerts } from '../bridge/usage-alerts.mjs';

const reset = Date.now() + 3600_000;
const usage = (used) => ({ providers: [{ id: 'claude', label: 'Claude', known: true, windows: [{ kind: 'fiveHour', remainingPercent: 100 - used, resetsAt: reset, renewed: false }] }, { id: 'codex', label: 'GPT', known: false, windows: [] }] });

test('below 80 says nothing; 80 says it once; 85 says it once more; repeats stay quiet', () => {
  assert.equal(usageAlerts(usage(79)).notes.length, 0);
  let r = usageAlerts(usage(81)); assert.equal(r.notes.length, 1); assert.match(r.notes[0].body, /81%/);
  r = usageAlerts(usage(82), r.state); assert.equal(r.notes.length, 0);
  r = usageAlerts(usage(86), r.state); assert.equal(r.notes.length, 1); assert.match(r.notes[0].body, /held/);
  r = usageAlerts(usage(90), r.state); assert.equal(r.notes.length, 0);
});
test('jumping straight past 85 gives one note, and a renewed window is silent', () => {
  assert.equal(usageAlerts(usage(88)).notes.length, 1);
  const u = usage(88); u.providers[0].windows[0].renewed = true; u.providers[0].windows[0].resetsAt = null;
  assert.equal(usageAlerts(u).notes.length, 0);
});

test('the note names the biggest user when it is known', () => {
  const r = usageAlerts(usage(81), {}, { biggestUser: 'Freelance-desk_dev' });
  assert.match(r.notes[0].body, /Biggest user this week: Freelance-desk_dev/);
  assert.doesNotMatch(usageAlerts(usage(81)).notes[0].body, /Biggest user/);
});
