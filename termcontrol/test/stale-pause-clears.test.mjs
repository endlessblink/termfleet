import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-stale-pause-'));
const settle = async (bots, id) => { for (let i = 0; i < 200 && bots.running.has(id); i++) await new Promise((r) => setTimeout(r, 5)); };
const readyComputer = () => { const home = tmp(); fs.mkdirSync(path.join(home, '.claude'), { recursive: true }); fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}'); fs.mkdirSync(path.join(home, '.codex'), { recursive: true }); fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}'); return { home }; };

test('an old provider pause clears itself once the bot answers a newer message', async () => {
  let now = Date.parse('2026-10-30T20:00:00Z');
  const bots = new Bots({ checks: readyComputer(), dir: tmp(), now: () => now, bins: { claude: '/c', codex: '/x' }, fill: () => null, providerGate: () => {},
    run: async () => ({ text: 'answer from codex' }) });
  const { bot } = bots.create({ name: 'Coach', cwd: os.tmpdir(), provider: 'codex' });
  const saved = bots.read(bot.id);
  saved.blocked = { code: 'provider-context', ask: 'Work paused before continuing: Claude launch denied', text: 'old message', queued: [], at: now, target: null };
  bots.write(saved);
  now += 60_000;
  bots.send(bot.id, 'a newer message');
  await settle(bots, bot.id);
  assert.equal(bots.view(bot.id).messages.at(-1).text, 'answer from codex');
  assert.equal(bots.read(bot.id).blocked, undefined, 'the stale Needs you card is gone');
});
