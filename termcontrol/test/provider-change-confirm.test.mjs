// Noam 2026-11-01 (R-21609): "The bot could not answer: Work paused before continuing: The provider change could not be confirmed."
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
function make() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-pc-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  return new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-pc-bots-')), notify: () => {}, run: async () => ({ text: 'ok' }) });
}
test('changing provider while a helper return is granted is confirmed, not refused for key order', () => {
  const bots = make();
  const { bot } = bots.create({ name: 'Switcher', cwd: os.tmpdir() });
  const b = bots.read(bot.id);
  b.ownerTaskReturn = { state: 'accepted', claimId: 'c1', helperReturn: { version: 1, state: 'granted', originMessageId: 'm1', generationId: 'g1', provider: 'claude', providerSnapshot: { configuredProvider: 'claude', activeProvider: 'claude', fallback: 'codex' }, expiresAt: Date.now() + 1e6 } };
  bots.write(b);
  const out = bots.changeProvider(bot.id, 'codex');
  assert.equal(out.ok, true, JSON.stringify(out));
});
