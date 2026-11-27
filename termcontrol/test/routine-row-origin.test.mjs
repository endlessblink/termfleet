// TF-224 (coach chat, 27 Nov ~10:00, his screenshot 13:40): the animation-reminder routine's English instruction was stored as an
// operator row with origin "system" and drawn as his own message. The routine hands its identity to the send
// ({kind:'routine', source_id}), but the automatic bot delivery drops it, so the stored row can no longer tell a routine from him.
// Stored-data side only: the routine's row must carry origin "routine" and which routine it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

test('a routine send is stored as a routine row, and the live delivery passes the routine on (TF-224)', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-routine-origin-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-routine-origin-bots-')), notify: () => {}, run: async () => new Promise(() => {}) });
  const { bot } = bots.create({ name: 'Coach', cwd: os.tmpdir() });
  // A routine is not a coordination peer (a `from` send is refused as coordination); it names itself with `routine`.
  const sent = bots.send(bot.id, 'Animation reminder for Noam. Read-only count.', { routine: { id: 'routine-54' } });
  assert.equal(sent.ok, true, 'the routine send is accepted');
  const row = bots.messages(bot.id).findLast((m) => m.role === 'operator');
  assert.equal(row.origin, 'routine', 'a send from a routine is stored as a routine row, not as "system"');
  assert.equal(row.routine?.id, 'routine-54', 'the row says which routine sent it');

  // The live path: server.mjs sendAutomaticDelivery is what routines.tick calls. It must hand the routine on to bots.send.
  const server = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  const at = server.indexOf('function sendAutomaticDelivery');
  const botSend = server.slice(at, at + 1200).match(/bots\.send\(pane\.id\.slice\(4\),text,\{([^}]*)\}\)/);
  assert.ok(botSend, 'the automatic delivery sends to the bot');
  assert.match(botSend[1], /routine\s*:/, 'the automatic delivery passes which routine sent it');
});
