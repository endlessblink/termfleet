// Noam 2026-11-01 (R-21749/50): "stopped gathering and didnt update anything" / "systemic failure again". A Codex helper in a folder whose status hook cannot run never reported its finish.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkBotEvents } from '../bridge/bot-events.mjs';
import { Bots } from '../bridge/bots.mjs';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-cf-'));
function setup(enrollments) {
  const bots = new Bots({ dir: tmp(), run: async () => ({ text: 'ok' }), fill: () => null, checks: { home: os.homedir() } });
  const { bot } = bots.create({ name: 'Quill', cwd: os.tmpdir() });
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'terminal-h', task: 'review the cleaning inventory' }]));
  if (enrollments) { const b = bots.read(bot.id); b.helperEnrollments = enrollments; bots.write(b); }
  const woke = [];
  bots.wake = (id, text, kind) => { woke.push({ text, kind }); return { ok: true }; };
  return { bots, woke };
}
const run = async (bots, seen, turn) => checkBotEvents({ bots, seen, panes: [{ id: 'terminal-h', provider: 'codex', turn }], readAsk: async () => null, answer: async () => ({}) });

test('a Codex helper with no working status hook: working then idle wakes its bot', async () => {
  const { bots, woke } = setup({ 'terminal-h|x': { unresolved: 'Codex lifecycle source or session identity is missing.' } });
  const seen = new Map();
  await run(bots, seen, 'working');
  await run(bots, seen, 'idle');
  assert.equal(woke.length, 1);
  assert.equal(woke[0].kind, 'helper-finished');
  assert.match(woke[0].text, /has finished/);
});

test('a Codex helper whose status hook works is left to that hook: no second wake', async () => {
  const { bots, woke } = setup({ 'terminal-h|x': { initializing: false, unresolved: null } });
  const seen = new Map();
  await run(bots, seen, 'working');
  await run(bots, seen, 'idle');
  assert.equal(woke.length, 0);
});
