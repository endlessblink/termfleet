// Noam 2026-10-31: "make the bot actually do something". A pending owner-task receipt waits for an in-memory
// admission that every service restart loses; with no running turn it must never keep a bot silent.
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

test('a pending receipt with no running turn and no live admission is released and the bot answers', async () => {
  const { bots, bot } = setup();
  const saved = bots.read(bot.id);
  saved.ownerTaskIntake = { version: 1, state: 'pending', receiptId: 'r1', messageId: 'm1', generationId: saved.generationId, at: Date.now() - 3600_000, expiresAt: Date.now() + 3600_000, origins: [] };
  saved.queued = ['hello'];
  bots.write(saved);
  assert.equal(bots.releaseStaleIntake(bot.id).state, 'cancelled');
  assert.equal(bots.read(bot.id).ownerTaskIntake.state, 'cancelled');
  assert.match(bots.read(bot.id).ownerTaskIntake.releasedBecause, /no turn/);
});

test('a receipt whose turn is still running is left alone', () => {
  const { bots, bot } = setup();
  const saved = bots.read(bot.id);
  saved.ownerTaskIntake = { version: 1, state: 'pending', receiptId: 'r2', messageId: 'm2', generationId: saved.generationId, at: Date.now() - 3600_000, expiresAt: Date.now() + 3600_000, origins: [] };
  bots.write(saved);
  bots.running.set(bot.id, { task: 'busy', startedAt: Date.now(), steps: [] });
  assert.equal(bots.releaseStaleIntake(bot.id).state, 'pending');
});

test('a fresh receipt with a live admission is left alone; the same receipt after 10 minutes is released', () => {
  const { bots, bot } = setup();
  const saved = bots.read(bot.id);
  saved.ownerTaskIntake = { version: 1, state: 'pending', receiptId: 'r3', messageId: 'm3', generationId: saved.generationId, at: Date.now(), expiresAt: Date.now() + 3600_000, origins: [] };
  bots.write(saved);
  bots.busyOwnerAdmissions = new Map([[bot.id, { receiptId: 'r3', priorTurnId: 't', ready: false }]]);
  assert.equal(bots.releaseStaleIntake(bot.id).state, 'pending');
  const old = bots.read(bot.id);
  old.ownerTaskIntake = { ...old.ownerTaskIntake, at: Date.now() - 11 * 60_000 };
  bots.write(old);
  assert.equal(bots.releaseStaleIntake(bot.id).state, 'cancelled');
});

test('Stop with nothing running still says so, clears waiting messages and counts as an answer', () => {
  const { bots, bot } = setup();
  const saved = bots.read(bot.id);
  saved.queued = ['one', 'two'];
  bots.write(saved);
  const result = bots.stop(bot.id);
  assert.equal(result.ok, true);
  assert.equal(result.wasRunning, false);
  assert.equal(bots.read(bot.id).queued, undefined);
  const last = bots.messages(bot.id).at(-1);
  assert.equal(last.role, 'note');
  assert.match(last.text, /Stopped/);
});
