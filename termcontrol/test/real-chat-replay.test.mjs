import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { scoreChat } from '../../scripts/lib/score-chat.mjs';

// S2.26: real recorded chat windows (scripts/record-chat-fixture.mjs) replayed through the same counting the daily scorecard uses.
const load = (name) => fs.readFileSync(new URL(`./fixtures/real-chats/${name}`, import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const window = (rows) => ({ since: Math.min(...rows.map((r) => Number(r.at))) - 1, until: Math.max(...rows.map((r) => Number(r.at))) + 1, now: Math.max(...rows.map((r) => Number(r.at))) + 60 * 60_000 });

test('dust scan chat (1 Nov): the replay finds the two hand-offs that carried a limit Noam never set', () => {
  const rows = load('dust-scan-2026-11-01.jsonl');
  const s = scoreChat(rows, { ...window(rows), name: 'pc-helper' });
  assert.ok(s.replies >= 5, 'the recorded window really contains bot replies');
  assert.equal(s.silentAfterFinish, 0, 'every finished agent was reported in this window');
  // Recorded truth of the day the dust update went wrong (complaint case 17). The scorer must keep seeing it; the fix is proven on new chats by the daily scorecard.
  assert.equal(s.inventedLimit, 2, 'the recorded invented limits are found');
});

test('routine one-time-check chat (20 Oct): routine rows are not counted as questions that need an ETA', () => {
  const rows = load('routine-one-time-check-2026-10-20.jsonl');
  const s = scoreChat(rows, { ...window(rows), name: 'Freelance-desk_dev' });
  assert.equal(s.noEta, 0);
  assert.equal(s.inventedLimit, 0);
});

test('negative control: the replay does catch a finished agent that was never reported', () => {
  const rows = load('dust-scan-2026-11-01.jsonl').filter((r) => r.role !== 'bot');
  const finished = rows.find((r) => r.role === 'event' && /^[a-f0-9]{64}$/.test(r.helperEventId || ''));
  if (!finished) return; // this window has no finish row to strip replies from; the unit checks above still apply
  const s = scoreChat(rows, { ...window(rows), name: 'pc-helper' });
  assert.ok(s.silentAfterFinish >= 1, 'without any bot reply the unreported finish is counted');
});

test('negative control: a reply that breaks the contract is counted', () => {
  const at = 1_700_000_000_000;
  const rows = [{ role: 'operator', at, text: 'hello' }, { role: 'bot', at: at + 1000, text: Array.from({ length: 400 }, (_, i) => `word${i}`).join(' ') }];
  const s = scoreChat(rows, { since: at - 1, until: at + 5000, now: at + 5000 });
  assert.equal(s.replies, 1);
  assert.ok(s.long + s.language + s.labels + s.ids + s.errand + s.plumbing + s.empty >= 1, 'an over-long reply is flagged');
});
