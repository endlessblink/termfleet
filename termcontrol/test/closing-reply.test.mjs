// Noam 2026-11-01 (R-21475): "no actual reply at the end". A turn that only handed work off ended with no text and the
// chat showed a placeholder. Rule: such a turn is asked once for a closing reply; nothing shows until it answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function make(replies, onRun = () => {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-close-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const prompts = [];
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-close-bots-')), notify: () => {}, run: async (runner, text) => { prompts.push(String(text || '')); onRun(bots, runner, prompts.length); return { text: replies[Math.min(prompts.length - 1, replies.length - 1)] }; } });
  return { bots, prompts };
}
const settle = async (bots, id) => { for (let i = 0; i < 600 && bots.running.has(id); i++) await wait(5); };

test('a turn that ends with no text is asked for a closing reply and the placeholder never shows', async () => {
  const { bots, prompts } = make(['', 'I handed the drafts to a terminal agent; it will report back here.']);
  const { bot } = bots.create({ name: 'Closer', cwd: os.tmpdir() });
  bots.send(bot.id, 'make the drafts', { owner: true });
  await settle(bots, bot.id);
  const texts = bots.messages(bot.id).filter((m) => m.role === 'bot').map((m) => m.text);
  assert.equal(prompts.length, 2, 'the bot is asked once more');
  assert.match(prompts[1], /closing reply/i);
  assert.ok(texts.includes('I handed the drafts to a terminal agent; it will report back here.'));
  assert.ok(!texts.some((t) => /without a written reply/.test(t)));
});

test('it asks only once: a second empty ending does not loop', async () => {
  const { bots, prompts } = make(['']);
  const { bot } = bots.create({ name: 'Closer2', cwd: os.tmpdir() });
  bots.send(bot.id, 'make the drafts', { owner: true });
  await settle(bots, bot.id);
  assert.equal(prompts.length, 2);
});

test('if the bot stays silent twice, the chat still gets a plain factual update, never the placeholder', async () => {
  const { bots } = make(['']);
  const { bot } = bots.create({ name: 'Closer3', cwd: os.tmpdir() });
  bots.send(bot.id, 'make the drafts', { owner: true });
  await settle(bots, bot.id);
  const texts = bots.messages(bot.id).filter((m) => m.role === 'bot').map((m) => m.text);
  assert.ok(texts.length === 1 && texts[0].length > 20 && !/without a written reply/.test(texts[0]));
});

test('a recorded handoff cannot make an empty-turn fallback promise execution or a later report', async () => {
  const { bots, prompts } = make([''], (manager, runner, attempt) => {
    if (attempt === 1) for (const row of [{ role: 'start-request', entry: 'delivery', state: 'received', pane: 'p', text: '' }, { role: 'handoff', pane: 'p', to: 'fixture-helper', text: 'Dispatch was recorded.' }]) manager.append(runner.id, row);
  });
  const { bot } = bots.create({ name: 'UnverifiedHandoff', cwd: os.tmpdir() });
  bots.send(bot.id, 'inspect the fixture', { owner: true });
  await settle(bots, bot.id);
  assert.equal(prompts.length, 2, 'the existing once-only closing reply is preserved');
  assert.equal(bots.running.has(bot.id), false);
  const answers = bots.messages(bot.id).filter(message => message.role === 'bot');
  assert.equal(answers.length, 1, 'the owner still receives a factual fallback');
  assert.equal(answers[0].text, 'A handoff to fixture-helper is recorded, but I have not verified that work started or received a checked result.');
  assert.doesNotMatch(answers[0].text, /they are working|I will report|will be woken/i);
});
