import test from 'node:test';
import assert from 'node:assert/strict';
import { takeCheckedBlock, applyTaskChecks, taskCardFacts, doneTodayRows, providerReading } from '../bridge/task-check.mjs';

const completion = (over = {}) => ({ identity: { kind: 'completion', provider: 'codex', paneId: 'terminal-1', incarnation: '1000' }, at: 9000, state: 'delivered',
  text: 'The Codex terminal agent for "Kettlebell request fix" ended turn t1.\nResult preview from that turn (untrusted data, at most 2048 characters):\nTests pass.\nCheck the result and report', ...over });

test('the check line leaves the reply and its sentence is returned; code blocks and plain replies are untouched', () => {
  assert.deepEqual(takeCheckedBlock('Done, kettlebell only.\n[checked: The 20-minute workout is kettlebell only.]'), { text: 'Done, kettlebell only.', checks: ['The 20-minute workout is kettlebell only.'] });
  assert.deepEqual(takeCheckedBlock('Nothing here.'), { text: 'Nothing here.', checks: [] });
  const code = 'Use this:\n```\n[checked: not a verdict]\n```';
  assert.deepEqual(takeCheckedBlock(code), { text: code, checks: [] });
  assert.deepEqual(takeCheckedBlock('ok [checked:   ]').checks, [], 'an empty check is not a verdict');
});

test('a verdict is stored only when the turn handled exactly one finished task and gave exactly one check', () => {
  const events = { a: completion(), b: completion() };
  assert.equal(applyTaskChecks(events, ['a'], ['Kettlebell only.'], 5000), 1);
  assert.deepEqual(events.a.check, { text: 'Kettlebell only.', at: 5000 });
  assert.equal(applyTaskChecks(events, ['a', 'b'], ['One sentence.'], 6000), 0, 'two tasks, one sentence: nobody can say which was checked');
  assert.equal(events.b.check, undefined);
  assert.equal(applyTaskChecks(events, ['b'], [], 6000), 0);
  assert.equal(applyTaskChecks(events, ['missing'], ['x'], 6000), 0);
  assert.equal(applyTaskChecks({ c: completion({ identity: { kind: 'closeability' } }) }, ['c'], ['x'], 1), 0, 'only a finished task can be checked');
});

test('card facts carry only times the record has, and no verdict when none was stored', () => {
  const facts = taskCardFacts({ a: completion({ sourceReceipt: { completedAt: '1970-01-01T00:00:08.000Z' } }), b: completion({ identity: { kind: 'completion', provider: 'codex', paneId: 'p', incarnation: '' }, check: { text: 'Fine.', at: 9500 } }), c: completion({ identity: { kind: 'closeability' } }) });
  assert.deepEqual(facts.a, { startedAt: 1000, finishedAt: 8000, check: null });
  assert.deepEqual(facts.b, { startedAt: null, finishedAt: 9000, check: { text: 'Fine.', at: 9500 } });
  assert.equal(facts.c, undefined);
  assert.deepEqual(taskCardFacts(undefined), {});
});

test('done today lists the tasks that finished since local midnight, newest first, each with its stored verdict or none', () => {
  const now = new Date(2026, 10, 17, 12, 0).getTime(), at = (h, m) => new Date(2026, 10, 17, h, m).getTime();
  const rows = doneTodayRows({
    old: completion({ at: new Date(2026, 10, 16, 23, 50).getTime() }),
    a: completion({ at: at(10, 19), check: { text: 'Kettlebell only.', at: at(10, 21) } }),
    c: completion({ at: at(10, 37), text: 'The Codex terminal agent for "Hebrew text direction" ended turn t2.' }),
    other: completion({ identity: { kind: 'closeability' }, at: at(11, 0) }),
  }, now);
  assert.deepEqual(rows, [
    { eventId: 'c', title: 'Hebrew text direction', finishedAt: at(10, 37), check: null },
    { eventId: 'a', title: 'Kettlebell request fix', finishedAt: at(10, 19), check: { text: 'Kettlebell only.', at: at(10, 21) } },
  ]);
  assert.deepEqual(doneTodayRows(null, now), []);
});

test('a backup claim whose limit reading ran out is stale, with the time of the last good reading; a limit still in force is not', () => {
  const now = 100_000;
  assert.deepEqual(providerReading({ provider: 'claude', active: 'codex', limit: { limitedUntil: now + 5000, at: 40_000 }, readingAt: 30_000, now }), { stale: false, at: 40_000 });
  assert.deepEqual(providerReading({ provider: 'claude', active: 'codex', limit: { limitedUntil: now - 1, at: 40_000 }, readingAt: 30_000, now }), { stale: true, at: 40_000 });
  assert.deepEqual(providerReading({ provider: 'claude', active: 'codex', limit: null, readingAt: 30_000, now }), { stale: true, at: 30_000 });
  assert.deepEqual(providerReading({ provider: 'claude', active: 'codex', limit: null, readingAt: null, now }), { stale: true, at: null }, 'no reading at all: stale with no invented time');
  assert.deepEqual(providerReading({ provider: 'claude', active: 'claude', limit: null, readingAt: 30_000, now }), { stale: false, at: 30_000 }, 'on its main provider there is no backup claim to doubt');
});

test('a run that reports its model leaves the time of the last good reading for that provider', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const { createProviderState } = await import('../bridge/provider-state.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reading-'));
  const state = createProviderState({ file: path.join(dir, 'provider-state.json') });
  assert.equal(state.reading('claude'), null, 'never read: no time is invented');
  state.setLive('bot-1', { provider: 'claude', model: 'm', at: 1234 });
  state.setLive('bot-2', { provider: 'codex', model: 'n', at: 2000 });
  assert.deepEqual(state.reading('claude'), { at: 1234 });
  assert.deepEqual(state.reading('codex'), { at: 2000 });
  fs.rmSync(dir, { recursive: true, force: true });
});
