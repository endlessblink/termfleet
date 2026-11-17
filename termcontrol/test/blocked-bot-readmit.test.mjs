// Proof test, 16 Nov 2026: scheduled messages fired while TermFleet was closed. The preflight parked each bot
// behind "…then tap Retry" (blocked.code 'terminals-down'). The terminal service came back, but nothing ever
// looked at the parked message again: health-coach_dev, Freelance-desk_dev and pc-helper stayed blocked.
// Rule: a message parked on a preflight fact is admitted again by itself once that fact is true no longer.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tc-readmit-'));
function computer({ terminals = true } = {}) {
  const home = tmp();
  for (const [folder, file] of [['.claude', '.credentials.json'], ['.codex', 'auth.json']]) {
    fs.mkdirSync(path.join(home, folder), { recursive: true });
    fs.writeFileSync(path.join(home, folder, file), '{}');
  }
  const socket = path.join(home, 'daemon.sock');
  if (terminals) fs.writeFileSync(socket, '');
  return { home, socket };
}
const settle = async (bots, id) => { for (let i = 0; i < 200 && bots.running.has(id); i++) await new Promise((r) => setTimeout(r, 5)); };
const asks = (bots, id) => bots.messages(id).filter((m) => m.role === 'needs-you');

test('a bot parked because the terminal service was down answers by itself once the service is back', async () => {
  const checks = computer({ terminals: false }); const seen = [];
  const bots = new Bots({ checks, dir: tmp(), bins: { claude: '/c', codex: '/x' }, fill: () => null, notify: () => {}, run: async (bot, text) => { seen.push(text); return { text: 'Good morning.' }; } });
  const { bot } = bots.create({ name: 'Coach', cwd: os.tmpdir() });
  bots.send(bot.id, 'Morning check-in');
  await settle(bots, bot.id);
  assert.equal(bots.read(bot.id).blocked?.code, 'terminals-down', 'parked on the terminal service');
  assert.deepEqual(seen, [], 'nothing ran while the service was down');

  bots.retryDue(); // the bridge's one-minute pass, service still down
  await settle(bots, bot.id);
  assert.equal(bots.read(bot.id).blocked?.code, 'terminals-down', 'still parked while the cause holds');
  assert.equal(asks(bots, bot.id).length, 1, 'and not asked a second time');

  fs.writeFileSync(checks.socket, ''); // TermFleet is open again
  bots.retryDue();
  await settle(bots, bot.id);
  assert.equal(bots.read(bot.id).blocked, undefined, 'the parked message was admitted again without a Retry tap');
  assert.equal(seen.length, 1, 'it ran');
  assert.match(seen[0], /Morning check-in/);

  bots.retryDue();
  await settle(bots, bot.id);
  assert.equal(seen.length, 1, 'and only once');
});

test('a block that is not a preflight fact, or whose fact still holds, is left for the owner', async () => {
  const checks = computer();
  const bots = new Bots({ checks, dir: tmp(), bins: { claude: '/c', codex: '/x' }, fill: () => null, notify: () => {}, run: async () => ({ text: 'ok' }) });
  const { bot } = bots.create({ name: 'Other', cwd: os.tmpdir() });
  const saved = bots.read(bot.id);
  saved.blocked = { code: 'provider-context', ask: 'Switch failed.', text: 'kept words', at: Date.now(), build: 'x' };
  bots.write(saved);
  bots.retryDue();
  await settle(bots, bot.id);
  assert.equal(bots.read(bot.id).blocked?.code, 'provider-context', 'a switch problem is not cleared by a healthy computer');

  const gone = bots.read(bot.id);
  gone.blocked = { code: 'folder-missing', ask: 'Home folder is gone.', text: 'kept words', at: Date.now() };
  gone.cwd = path.join(checks.home, 'no-such-folder');
  bots.write(gone);
  bots.retryDue();
  await settle(bots, bot.id);
  assert.equal(bots.read(bot.id).blocked?.code, 'folder-missing', 'the folder is still missing, so it stays parked');
});

test('a paused bot is not started by the service coming back', async () => {
  const checks = computer({ terminals: false }); const seen = [];
  const bots = new Bots({ checks, dir: tmp(), bins: { claude: '/c', codex: '/x' }, fill: () => null, notify: () => {}, run: async (bot, text) => { seen.push(text); return { text: 'ok' }; } });
  const { bot } = bots.create({ name: 'Paused', cwd: os.tmpdir() });
  bots.send(bot.id, 'Evening check-in');
  await settle(bots, bot.id);
  const saved = bots.read(bot.id);
  assert.equal(saved.blocked?.code, 'terminals-down');
  saved.paused = true;
  bots.write(saved);
  fs.writeFileSync(checks.socket, '');
  bots.retryDue();
  await settle(bots, bot.id);
  assert.equal(bots.read(bot.id).blocked?.code, 'terminals-down', 'his pause wins');
  assert.deepEqual(seen, []);
});
