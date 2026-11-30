// Stop with nothing running. (The busy-owner receipt these tests once covered is gone: TF-215, busy-message-waits.test.mjs.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-intake-'));
  const calls = [];
  const bots = new Bots({ dir: path.join(dir, 'bots'), run: async (...args) => { calls.push(args); return { text: 'ok' }; } });
  const { bot } = bots.create({ name: 'Desk', cwd: os.tmpdir() });
  return { bots, bot, calls };
}

test('Stop with nothing running still says so, clears waiting messages and counts as an answer', () => {
  const { bots, bot } = setup();
  const saved = bots.read(bot.id);
  saved.queued = ['one', 'two'];
  bots.write(saved);
  const result = bots.stop(bot.id);
  assert.equal(result.ok, true);
  assert.equal(result.wasRunning, false);
  assert.equal(bots.queues.get(bot.id).length,0);
  const last = bots.messages(bot.id).at(-1);
  assert.equal(last.role, 'note');
  assert.match(last.text, /Stopped|נעצר/);
});
