// v3 waiting strip (manager R-35011): putting a waiting line away is a stored fact on the server, not a setting of one device, so the
// phone and the desktop agree. One key per bot (the line he put away); a new line has a new key and shows again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

test('a dismissed waiting line is stored on the bot and carried by its summary', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-dismiss-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-dismiss-bots-')), notify: () => {}, run: async () => ({ text: 'ok' }) });
  const { bot } = bots.create({ name: 'Desk', cwd: os.tmpdir() });
  assert.equal(bots.summary(bot.id).dismissedAttention ?? null, null);
  assert.deepEqual(bots.dismissAttention(bot.id, 'attention:blocked:"Check what happened"'), { ok: true });
  assert.equal(bots.summary(bot.id).dismissedAttention, 'attention:blocked:"Check what happened"');
  assert.ok(bots.dismissAttention(bot.id, '').error, 'an empty key is refused');
  assert.ok(bots.dismissAttention(bot.id, 'x'.repeat(2001)).error, 'an oversized key is refused');
  assert.ok(bots.dismissAttention('ffffffffffff', 'k').error, 'an unknown bot is refused');
});

test('the server has the one door for it', () => {
  const server = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /url\.pathname === '\/api\/bot\/attention\/dismiss' && req\.method === 'POST'/);
  assert.match(server, /bots\.dismissAttention\(body\.id, body\.key\)/);
});
