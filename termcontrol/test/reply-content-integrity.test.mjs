import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { replyProblem, stripCockpitLines, takeDoneBlock } from '../bridge/reply-contract.mjs';
import { Bots } from '../bridge/bots.mjs';
import { parseQuestion, findMedia } from '../bridge/bot-questions.mjs';
import { parseChecklist, carryCard } from '../bridge/bot-checklist.mjs';
import { takeAccessBlock } from '../bridge/folder-access.mjs';
import { takeDoneWhen, takeOrderDone, takeMet } from '../bridge/work-order.mjs';
import { readableReply } from '../bridge/readable-replies.mjs';

const prompt = 'Copy this prompt:\n\n```text\nGoal: Keep every reply recoverable\nTask: Check the delivered route\n[done: R-123]\n[done-when]Keep this instruction[/done-when]\nInternal example: 0123456789abcdef\n```';
const controls = '[question]\nWhich route?\n- First\n- Second\n[/question]\n[checklist]\nPick a route\n- [ ] First\n- [x] Second\n[/checklist]\n[access: /tmp/literal/path]\n[done-when]\n- Retain every character\n[/done-when]\n[met: 1,2]\n[order-done]\nhttps://example.org/literal.png';

test('all reply control parsers treat complete and unfinished fenced instructions as literal', () => {
  for (const fence of ['```', '~~~~']) for (const close of ['', `\n${fence}`]) {
    const input = `Copy this prompt:\n${fence}text\n${controls}${close}`;
    assert.deepEqual(parseQuestion(input), { text: input, question: null });
    assert.deepEqual(parseChecklist(input), { text: input, checklist: null });
    assert.deepEqual(findMedia(input), { text: input, media: [] });
    assert.deepEqual(takeAccessBlock(input), { text: input, path: null });
    assert.deepEqual(takeDoneWhen(input), { text: input, checks: [] });
    assert.deepEqual(takeOrderDone(input), { text: input, done: false });
    assert.deepEqual(takeMet(input), { text: input, met: [] });
    assert.equal(carryCard('No card needed.', [input]), 'No card needed.');
  }
});

test('a real control after a fenced example is parsed at its original position', () => {
  const input = `\`\`\`text\n${controls}\n\`\`\``;
  assert.deepEqual(takeAccessBlock(`${input}\n[access: /tmp/real/path]`), { text: input, path: '/tmp/real/path' });
  assert.deepEqual(takeOrderDone(`${input}\n[order-done]`), { text: input, done: true });
});

test('literal fenced content survives all cockpit and completion extraction', () => {
  assert.equal(stripCockpitLines(prompt), prompt);
  assert.deepEqual(takeDoneBlock(prompt), { text: prompt, ids: [] });
  assert.deepEqual(takeDoneBlock(`${prompt}\n[done: R-456]`), { text: prompt, ids: ['R-456'] });
});

test('cockpit prose can be removed without deleting a following payload', () => {
  assert.equal(stripCockpitLines(`Goal: Explain the result\nTask: Checking it\n${prompt}`), prompt);
});

test('fence delimiters use their opening type and length and preserve unfinished drafts', () => {
  for (const text of [
    '~~~~text\nGoal: keep\n```\nTask: keep too\n~~~~',
    '````text\nGoal: keep\n```\nTask: keep too\n````',
    '```text\nGoal: keep unfinished\nTask: keep too',
  ]) assert.equal(stripCockpitLines(text), text);
});

test('presentation reflow preserves inline lists, whitespace and code-like fence lines inside literal prompts', () => {
  for (const fence of ['```', '~~~~']) {
    const text = `${fence}text\r\n1. Keep this. 2. Keep that.\r\n${fence}not-a-closing-fence\r\n${'Leave this long sentence untouched. '.repeat(30)}\r\n${fence}`;
    assert.equal(readableReply(text).text, text);
  }
});

test('reply checks inspect prose rather than a requested prompt payload', () => {
  assert.equal(replyProblem('print the full prompt here', prompt), null);
  assert.equal(replyProblem('תכתוב לי פרומפט להעתקה', `הנה הפרומפט:\n\n${prompt.slice(prompt.indexOf('```'))}`), null);
});

test('a request to print a prompt requires a nonempty complete copyable payload', () => {
  for (const reply of ['Provided above.', 'Ready.', 'Sent.', '```text\n```', '```text\nunfinished']) {
    assert.equal(replyProblem('print the full prompt here', reply)?.kind, 'prompt', reply);
  }
  assert.equal(replyProblem('why did the prompt disappear?', 'I am checking the saved reply.'), null);
});

test('ordinary answers and stop acknowledgments require no prompt payload', () => {
  assert.equal(replyProblem('what happens next?', 'I am checking the saved reply.'), null);
  assert.equal(replyProblem('stop', 'Stopped.'), null);
});

test('long fenced prompts are persisted intact for main, side and echoed replies after reload', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-prompt-integrity-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bots = new Bots({ dir });
  const { bot } = bots.create({ name: 'Prompt integrity fixture', cwd: os.tmpdir() });
  const id = bot.id;
  const payload = prompt.replace('Task: Check the delivered route', `Task: Check the delivered route\n${'Keep every requested instruction. '.repeat(300)}`);
  for (const extra of [{}, { side: { forward: false } }, { echo: true }]) {
    const entry = bots.append(id, { role: 'bot', text: payload, ...extra });
    assert.equal(entry.text, payload);
    assert.equal(new Bots({ dir }).messages(id).at(-1).text, payload);
  }
});

test('accepted owner turn publishes a full literal prompt through the real reply-control pipeline', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-prompt-owner-turn-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const home = path.join(dir, 'home');
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  const socket = path.join(dir, 'daemon.sock');
  fs.writeFileSync(socket, '');
  const payload = `Copy this prompt:\n\n\`\`\`text\nGoal: Preserve the complete instructions\nTask: Check the actual reply\n${controls}\n[keep: R-123]\nNOTHING_NEW\n${'Preserve every sentence. '.repeat(250)}\n\`\`\``;
  let calls = 0;
  const bots = new Bots({ dir: path.join(dir, 'bots'), checks: { home, socket }, bins: { claude: '/bin/true' }, run: async () => { calls++; return { text: payload }; } });
  bots.ownerWordsBase = path.join(dir, 'owner-words');
  const { bot } = bots.create({ name: 'Literal prompt turn', cwd: os.tmpdir() });
  bots.pendingSort = new Map([[bot.id, ['R-123', 'R-124']]]);
  let sorted = false;
  bots.sortApplied = () => { sorted = true; };
  assert.equal(bots.send(bot.id, 'Print the full prompt here.', { owner: true }).ok, true);
  for (let i = 0; i < 400 && bots.running.has(bot.id); i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(bots.running.has(bot.id), false);
  const replies = bots.messages(bot.id).filter(message => message.role === 'bot');
  assert.equal(calls, 1, 'literal instructions must not cause a correction model turn');
  assert.equal(replies.length, 1);
  assert.equal(replies[0].text, payload);
  assert.equal(sorted, false, 'literal keep markers cannot change request status');
  for (const field of ['question', 'checklist', 'media']) assert.equal(replies[0][field], undefined);
  assert.equal(new Bots({ dir: path.join(dir, 'bots') }).messages(bot.id).find(message => message.id === replies[0].id)?.text, payload);
});
