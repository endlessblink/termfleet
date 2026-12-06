// TF-264 (6 Dec 2026): commit 0876081e3 asked "is this a Hebrew chat?" through `this.lastOwnerText`, a helper defined nowhere.
// One caller swallowed the crash and always answered "not Hebrew"; the other let it through, so Noam's chat showed
// "Work paused before continuing: this.lastOwnerText is not a function" and the bot stayed paused. Real Bots, fake engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const HEBREW = /[֐-׿]/;

function fixture(t, run) {
  const root = fs.mkdtempSync('/tmp/tf-blockers-hebrew-'), home = path.join(root, 'home');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [dir, file] of [['.claude', '.credentials.json'], ['.codex', 'auth.json']]) {
    fs.mkdirSync(path.join(home, dir), { recursive: true }); fs.writeFileSync(path.join(home, dir, file), '{}');
  }
  const socket = path.join(root, 'daemon.sock'); fs.writeFileSync(socket, '');
  const bins = Object.fromEntries(['claude', 'codex'].map(provider => {
    const file = path.join(root, provider); fs.writeFileSync(file, '#!/bin/sh\nexit 91\n', { mode: 0o700 }); return [provider, file];
  }));
  const bots = new Bots({ dir: path.join(root, 'bots'), bins, checks: { home, socket }, fill: () => null, contextTokens: () => 0, notify: () => {}, run });
  bots.codexHome = home; bots.requirementsDir = path.join(root, 'requirements');
  const { bot } = bots.create({ name: 'Hebrew fixture', cwd: root, provider: 'codex', fallback: 'none' });
  const initial = bots.read(bot.id); initial.sessions.codex = 'private-parent-session'; bots.write(initial);
  const wait = async () => { await pause(5); for (let n = 0; n < 400 && bots.running.has(bot.id); n++) await pause(2); };
  return { bots, id: bot.id, wait };
}

test('the Hebrew-chat answer is defined once and is true for a chat he writes in Hebrew, false for an English one', async t => {
  const f = fixture(t, async () => ({ text: 'בסדר.' }));
  assert.equal(typeof f.bots.isHebrewChat, 'function');
  assert.equal(f.bots.isHebrewChat(f.id), false, 'no owner message yet');
  assert.equal(f.bots.send(f.id, 'Please check the first file.', { owner: true, sendId: 'en' }).ok, true); await f.wait();
  assert.equal(f.bots.isHebrewChat(f.id), false, 'he wrote in English');
  assert.equal(f.bots.send(f.id, 'תבדוק בבקשה את הקובץ הראשון.', { owner: true, sendId: 'he' }).ok, true); await f.wait();
  assert.equal(f.bots.isHebrewChat(f.id), true, 'his latest message is Hebrew');
  assert.equal(f.bots.isHebrewChat('000000000000'), false, 'an unknown bot is never a crash');
});

test('an expired sign-in in a Hebrew chat becomes one Hebrew line, never a raw exception and never a paused bot', async t => {
  const f = fixture(t, async () => ({ error: 'Invalid API key · Please run /login' }));
  assert.equal(f.bots.send(f.id, 'מה חדש היום?', { owner: true, sendId: 'auth' }).ok, true); await f.wait();
  const rows = f.bots.messages(f.id), errors = rows.filter(m => m.role === 'error').map(m => String(m.text));
  assert.equal(rows.filter(m => /is not a function|TypeError|Work paused before continuing/i.test(String(m.text || ''))).length, 0,
    `no raw exception text in the chat (error lines: ${JSON.stringify(errors)})`);
  assert.equal(f.bots.read(f.id).blocked, undefined, 'the bot is not paused by the sign-in line');
  assert.equal(errors.length, 1, `exactly one error line (${JSON.stringify(errors)})`);
  assert.match(errors[0], HEBREW, 'the sign-in guidance is in his language');
  assert.doesNotMatch(errors[0], /Invalid API key|\/login/, 'the engine\'s raw words are not shown');
});

test('a failure inside the bridge while finishing a turn pauses with a plain line in his language; the raw exception stays out of the chat', async t => {
  const f = fixture(t, async () => ({ text: 'בסדר.' }));
  assert.equal(f.bots.send(f.id, 'תבדוק בבקשה את הקובץ הראשון.', { owner: true, sendId: 'he' }).ok, true); await f.wait();
  // The same door drain() uses when anything throws after the engine answered.
  const boom = new TypeError('this.somethingMissing is not a function');
  assert.equal(typeof f.bots.pauseAfterFailure, 'function', 'drain() pauses through one door that words the line');
  f.bots.pauseAfterFailure(f.id, '', boom);
  const last = f.bots.messages(f.id).filter(m => m.role === 'error').at(-1);
  assert.ok(last, 'a pause line is shown');
  assert.match(String(last.text), HEBREW);
  assert.doesNotMatch(String(last.text), /is not a function|somethingMissing|TypeError/);
  assert.match(String(f.bots.read(f.id).blocked?.detail || ''), /somethingMissing is not a function/, 'the raw cause is kept for the builder, outside the chat');
});
