import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { helperState } from '../bridge/bot-events.mjs';

test('S2.64: the bots list gets the working helper\'s real progress, with steps from its own task list', () => {
  const now = 10_000_000;
  const bot = { id: 'b1', helpers: [{ paneId: 'terminal-h', at: now - 120_000 }] };
  const pane = { id: 'terminal-h', turn: 'working', alive: true, updatedAt: now - 2000,
    todos: [{ status: 'completed', content: 'a' }, { status: 'in_progress', content: 'b', activeForm: 'Doing b' }, { status: 'pending', content: 'c' }] };
  const s = helperState(bot, [pane], now);
  assert.equal(s.waitingOn, 1);
  assert.deepEqual(s.helperProgress?.steps, { done: 1, total: 3 });
});
test('S2.64: the bots list row uses the shared progress label', () => {
  const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(html, /const helperLeft=b=>\{const live=b\.helperProgress\?progressView\(b\.helperProgress\)\.label/);
});
