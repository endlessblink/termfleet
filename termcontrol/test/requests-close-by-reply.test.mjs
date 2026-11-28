// Noam 2026-11-01 (R-21650/51): "if something is done - it should be cleared from here... I dont need to clear each one manually".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { takeDoneBlock } from '../bridge/reply-contract.mjs';
import { Bots } from '../bridge/bots.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('the done line is taken out of the text and its ids returned', () => {
  assert.deepEqual(takeDoneBlock('הכל הושלם ונבדק.\n[done: R-7, R-9]'), { text: 'הכל הושלם ונבדק.', ids: ['R-7', 'R-9'] });
  assert.deepEqual(takeDoneBlock('No done line'), { text: 'No done line', ids: [] });
});

test('a reply that finishes requests closes exactly those ids and shows no done line', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-done-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-done-bots-')), notify: () => {}, run: async () => ({ text: 'The redirects are live and I checked them.\n[done: R-7]' }) });
  const { bot } = bots.create({ name: 'Closer', cwd: os.tmpdir() });
  const closed = [];
  bots.requestsClosed = (id, ids) => closed.push({ id, ids });
  bots.send(bot.id, 'fix the redirects', { owner: true });
  for (let i = 0; i < 600 && (bots.running.has(bot.id) || !closed.length); i++) await wait(5);
  assert.deepEqual(closed, [{ id: bot.id, ids: ['R-7'] }]);
  const shown = bots.messages(bot.id).filter((m) => m.role === 'bot').map((m) => m.text).join('\n');
  assert.doesNotMatch(shown, /\[done:/);
  assert.match(shown, /redirects are live/);
});

test('the prompt tells the bot how to close finished requests, and the server closes only this bot\'s own items', () => {
  const bots = fs.readFileSync(new URL('../bridge/bot-run.mjs', import.meta.url), 'utf8');
  assert.match(bots, /\[done: R-12, R-13\]/);
  const server = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /bots\.requestsClosed = /);
  assert.match(server, /source === `bot:\$\{botId\}`/);
});
