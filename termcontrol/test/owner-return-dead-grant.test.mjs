// Noam 2026-11-01 (R-21620/21): "The bot could not answer: The bot session identity could not be recorded ... investigation is required." repeated on every message.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
test('a cancelled or blocked return capability never makes a normal turn an owner-return turn', async () => {
  for (const state of ['cancelled', 'blocked']) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-dg-'));
    for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
    fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
    fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
    fs.writeFileSync(path.join(home, 'daemon.sock'), '');
    let seen = 'unset', bots;
    bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-dg-bots-')), notify: () => {}, run: async () => { seen = bots.running.get(bot.id)?.ownerReturnClaimId ?? null; return { text: 'ok' }; } });
    var { bot } = bots.create({ name: 'Dead' + state, cwd: os.tmpdir() });
    const b = bots.read(bot.id);
    b.ownerTaskReturn = { state: 'accepted', claimId: 'c1', requestIds: [], helperReturn: { version: 1, state, originMessageId: 'm1', generationId: b.generationId, provider: 'codex', providerSnapshot: { configuredProvider: 'claude', activeProvider: 'codex', fallback: 'codex' }, sessionId: 's1', expiresAt: Date.now() + 1e6 } };
    bots.write(b);
    bots.send(bot.id, 'hello', { owner: true });
    for (let i = 0; i < 600 && (bots.running.has(bot.id) || seen === 'unset'); i++) await wait(5);
    assert.equal(seen, null, `grant ${state} must not make the turn an owner-return turn`);
  }
});

test('turn admission requires a live (granted) return capability', () => {
  const src = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  assert.match(src, /ownerClaim\?\.state === 'accepted' && ownerClaim\.helperReturn\?\.state === 'granted' && this\.ownerReturnScope/);
});
