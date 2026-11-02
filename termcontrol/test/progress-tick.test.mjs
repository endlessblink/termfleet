// Noam 2026-11-02 (R-21942): "scheduled check never happened".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkBotEvents } from '../bridge/bot-events.mjs';
import { Bots } from '../bridge/bots.mjs';
import { replyProblem } from '../bridge/reply-contract.mjs';
const M = 60_000;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-pt-'));
test('while an agent works the system posts its own latest step every 5 minutes, without any model turn', async () => {
  const bots = new Bots({ dir: tmp(), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const { bot } = bots.create({ name: 'Quill', cwd: os.tmpdir() });
  const t0 = 1_000_000_000_000;
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'scan', at: t0 }]));
  bots.wake = () => ({ ok: true });
  const seen = new Map();
  const look = (now, task) => checkBotEvents({ bots, seen, now, panes: [{ id: 'terminal-h', provider: 'claude', turn: 'working', statedTask: task }], readAsk: async () => null, answer: async () => ({}) });
  await look(t0 + 1 * M, 'Installing gdu'); await look(t0 + 4 * M, 'Installing gdu');
  assert.equal(bots.messages(bot.id).filter((m) => m.role === 'event').length, 0);
  await look(t0 + 6 * M, 'Timing the scan'); await look(t0 + 8 * M, 'Timing the scan');
  const rows = bots.messages(bot.id).filter((m) => m.role === 'event');
  assert.equal(rows.length, 1);
  assert.match(rows[0].text, /Timing the scan · running 6 min/);
  await look(t0 + 12 * M, 'Writing results');
  assert.equal(bots.messages(bot.id).filter((m) => m.role === 'event').length, 2);
});
test('a reply may not promise a check at a specific time', () => {
  assert.equal(replyProblem('install the faster search', 'In progress. I will report when it returns; the next scheduled check is at 01:03.')?.kind, 'promise');
  assert.equal(replyProblem('install the faster search', 'The tool is installed and timing the scan now.'), null);
});
test('the real wordings of a promised check time are caught', () => {
  for (const t of ['The overall job has taken longer than usual; I’ve scheduled another check for 09:50, without starting another full scan.', 'Home storage view is checking; with another check scheduled for **08:17**.', 'I have set the next follow-up check at 10:05.'])
    assert.equal(replyProblem('fast scan', t)?.kind, 'promise', t);
  assert.equal(replyProblem('fast scan', 'Dust finished in 10 seconds and one folder needs access.'), null);
});
