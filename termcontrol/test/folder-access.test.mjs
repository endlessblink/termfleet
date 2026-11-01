import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validAccessPath, takeAccessBlock, accessQuestion, isAllow } from '../bridge/folder-access.mjs';
import { Bots } from '../bridge/bots.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const home = '/home/someone';
const yes = () => true;

test('only a real, ordinary, deep-enough folder can be offered', () => {
  assert.equal(validAccessPath('/home/someone/work/pc-cleaner', { home, isDir: yes }), '/home/someone/work/pc-cleaner');
  for (const bad of ['/', '/home', home, '/home/someone/.ssh/keys', '/home/someone/.config/x', '/home/someone/work/../.ssh/id', 'relative/path', '/etc', '/home/someone/proj/node_modules/x']) assert.equal(validAccessPath(bad, { home, isDir: yes }), null, bad);
  assert.equal(validAccessPath('/home/someone/work/missing', { home, isDir: () => false }), null);
});

test('the access line is taken out and the card has Allow and Not now', () => {
  assert.deepEqual(takeAccessBlock('I need the folder. [access: /home/someone/work/x]'), { text: 'I need the folder.', path: '/home/someone/work/x' });
  assert.match(accessQuestion('Helper', '/home/someone/work/x', false), /\[question\][\s\S]*- Allow\n- Not now/);
  assert.ok(isAllow('Allow') && isAllow('אפשר') && !isAllow('Not now') && !isAllow('allow everything please'));
});

function make(reply) {
  const home2 = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-fa-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home2, d));
  fs.writeFileSync(path.join(home2, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home2, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home2, 'daemon.sock'), '');
  return new Bots({ checks: { home: home2, socket: path.join(home2, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-fa-bots-')), notify: () => {}, run: async () => ({ text: reply() }) });
}

test('a bot asks, Noam taps Allow, and the folder is added; Not now adds nothing; a forbidden folder never becomes a card', async () => {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-fa-target-'));
  fs.mkdirSync(path.join(target, 'a', 'b'), { recursive: true });
  const folder = path.join(target, 'a', 'b');
  let reply = `I need to write there. [access: ${folder}]`;
  const bots = make(() => reply);
  const { bot } = bots.create({ name: 'Asker', cwd: os.tmpdir() });
  bots.send(bot.id, 'please create the project', { owner: true });
  for (let i = 0; i < 600 && (bots.running.has(bot.id) || !bots.read(bot.id).pendingAccess); i++) await wait(5);
  assert.equal(bots.read(bot.id).pendingAccess?.path, folder);
  const card = bots.messages(bot.id).filter((m) => m.role === 'bot').at(-1);
  assert.ok(card.question && card.question.options.length === 2, 'a card with two buttons');
  assert.doesNotMatch(card.text, /\[access:/);
  reply = 'Done.';
  bots.send(bot.id, 'Not now', { owner: true });
  for (let i = 0; i < 400 && bots.running.has(bot.id); i++) await wait(5);
  assert.deepEqual(bots.read(bot.id).extraRoots || [], []);
  // ask again, then allow
  reply = `Again. [access: ${folder}]`;
  bots.send(bot.id, 'try again', { owner: true });
  for (let i = 0; i < 600 && (bots.running.has(bot.id) || !bots.read(bot.id).pendingAccess); i++) await wait(5);
  reply = 'Writing now.';
  bots.send(bot.id, 'Allow', { owner: true });
  for (let i = 0; i < 400 && bots.running.has(bot.id); i++) await wait(5);
  assert.deepEqual(bots.read(bot.id).extraRoots, [folder]);
  assert.equal(bots.read(bot.id).pendingAccess, undefined);
  // a forbidden folder is ignored
  reply = 'Hmm. [access: /home]';
  bots.send(bot.id, 'and another', { owner: true });
  for (let i = 0; i < 400 && bots.running.has(bot.id); i++) await wait(5);
  assert.equal(bots.read(bot.id).pendingAccess, undefined);
});

test('the run opens the allowed folders and the prompt tells the bot how to ask', () => {
  const src = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  assert.match(src, /\.\.\.\(bot\.extraRoots \|\| \[\]\)/);
  assert.match(src, /\[access: \/absolute\/folder\]/);
});
