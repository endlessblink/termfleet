// Noam 2026-11-01 (R-21611..13): "on Codex (backup) until Claude resets 19:00 - this is a mistake, claude has more usage".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
function make() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-sf-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  let now = 1_000_000_000_000;
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-sf-bots-')), notify: () => {}, now: () => now, run: async () => ({ text: 'ok' }) });
  return { bots, at: () => now };
}
test('a failed switch back to Claude pauses it for ten minutes at most and never shows a reset time', () => {
  const { bots, at } = make();
  const { bot } = bots.create({ name: 'Back', cwd: os.tmpdir() });
  const b = bots.read(bot.id);
  b.provider = 'claude'; b.active = 'codex'; b.failedProviderSwitch = { target: 'claude' };
  bots.write(b);
  bots.holdProviderWork(bot.id, '', 'Work paused before continuing: The provider change could not be confirmed.');
  const h = bots.health().claude;
  assert.equal(h.kind, 'switch-failed');
  assert.ok(h.limitedUntil - at() <= 10 * 60_000 + 1000, 'short pause');
  const view = bots.view?.(bot.id) || bots.list?.().find((x) => x.id === bot.id);
  assert.ok(!view?.mainResetsAt, 'no reset time is claimed');
});

test('an older record that says "switch failed for 3 hours" is read as the ten-minute pause', () => {
  const { bots, at } = make();
  bots.providerState.setLimit('claude', { limitedUntil: at() + 3 * 3600_000, resetKnown: true, text: 'switch failed', at: at() });
  assert.equal(bots.health().claude.kind, 'switch-failed');
  assert.ok(bots.health().claude.limitedUntil - at() <= 10 * 60_000);
});
