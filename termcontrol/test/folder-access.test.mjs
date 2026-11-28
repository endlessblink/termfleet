import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validAccessPath, takeAccessBlock, takeAccessBlocks, accessQuestion, accessDeadEnd, isAllow } from '../bridge/folder-access.mjs';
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
  const src = fs.readFileSync(new URL('../bridge/bot-run.mjs', import.meta.url), 'utf8');
  assert.match(src, /\.\.\.\(bot\.extraRoots \|\| \[\]\)/);
  assert.match(src, /\[access: \/absolute\/folder\]/);
});

// pc-helper 9 Nov 23:14-23:31 (S2.92): the bot drew its own 'Allow / Not now' card for three settings folders, Noam tapped Allow,
// nothing was granted, and the next reply showed raw [access: ...] lines for folders that can never be opened.
test('every access line is read, and a dead-end Allow is named before it can show', () => {
  assert.deepEqual(takeAccessBlocks('Need these.\n\n[access: /home/someone/work/a]\n\n[access: /home/someone/work/b]'), { text: 'Need these.', paths: ['/home/someone/work/a', '/home/someone/work/b'] });
  assert.match(accessQuestion('Helper', ['/x/y/a', '/x/y/b'], false), /write in \/x\/y\/a, \/x\/y\/b\?/);
  const valid = (folder) => validAccessPath(folder, { home, isDir: yes });
  const protectedAsk = accessDeadEnd({ text: 'The rule is a draft.\n\n[access: /home/someone/.claude]\n\n[access: /home/someone/.config/opencode]' }, { valid });
  assert.equal(protectedAsk.kind, 'protected-folder');
  assert.deepEqual(protectedAsk.refused, ['/home/someone/.claude', '/home/someone/.config/opencode']);
  assert.match(protectedAsk.instruction, /terminal agent/);
  const fake = accessDeadEnd({ text: 'The rule is not installed yet.', question: { text: 'Allow access to these three folders to install the drafted rule?', options: ['Allow', 'Not now'] } }, { valid });
  assert.equal(fake.kind, 'fake-allow');
  assert.equal(accessDeadEnd({ text: 'I need it. [access: /home/someone/work/a]' }, { valid }), null, 'an ordinary folder is the real card');
  assert.equal(accessDeadEnd({ text: 'Pick one.', question: { text: 'Which format?', options: ['Short', 'Long'] } }, { valid }), null, 'an ordinary question is untouched');
  assert.equal(accessDeadEnd({ text: 'Plan ready.', question: { text: 'Start the cut?', options: ['Approve', 'Not yet'] } }, { valid }), null, 'an approval that is not about access is untouched');
});

test('a protected folder ask is rewritten once and never ends as a raw line or a silent nothing; two folders make one card and one Allow grants both', async () => {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-fa-two-'));
  const a = path.join(target, 'p', 'a'), b = path.join(target, 'p', 'b');
  for (const d of [a, b]) fs.mkdirSync(d, { recursive: true });
  const replies = ['The rule is a draft. [access: /home/nobody-here/.claude]', 'This step needs a place I may not write.\n[question]\nHand it to a terminal agent?\n- Yes\n- Not now\n[/question]'];
  let calls = 0, reply = () => replies[Math.min(calls++, replies.length - 1)];
  const bots = make(() => reply());
  const { bot } = bots.create({ name: 'Asker', cwd: os.tmpdir() });
  bots.send(bot.id, 'install the rule', { owner: true });
  for (let i = 0; i < 800 && (bots.running.has(bot.id) || calls < 2); i++) await wait(5);
  const shown = bots.messages(bot.id).filter((m) => m.role === 'bot');
  assert.equal(calls, 2, 'the dead-end reply was sent back once');
  assert.ok(shown.every((m) => !/\[access:/.test(m.text)), 'no raw access line reaches the chat');
  assert.equal(shown.at(-1).question.options[0], 'Yes');
  assert.equal(bots.read(bot.id).pendingAccess, undefined);
  reply = () => `I need both.\n\n[access: ${a}]\n\n[access: ${b}]`;
  bots.send(bot.id, 'now the project folders', { owner: true });
  for (let i = 0; i < 800 && (bots.running.has(bot.id) || !bots.read(bot.id).pendingAccess); i++) await wait(5);
  assert.deepEqual(bots.read(bot.id).pendingAccess.paths, [a, b]);
  reply = () => 'Writing now.';
  bots.send(bot.id, 'Allow', { owner: true });
  for (let i = 0; i < 400 && bots.running.has(bot.id); i++) await wait(5);
  assert.deepEqual(bots.read(bot.id).extraRoots, [a, b]);
});
