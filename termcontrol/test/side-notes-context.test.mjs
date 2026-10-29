import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

const render = notes => {
  const bot = { sideNotes: structuredClone(notes) };
  let writes = 0;
  const result = Bots.prototype.withSideNotes.call({ read: () => bot, write: () => writes++ }, 'fixture', 'CURRENT OWNER CORRECTION');
  assert.equal(writes, 1);
  assert.equal(bot.sideNotes, undefined);
  assert.ok(result.endsWith('CURRENT OWNER CORRECTION'));
  assert.match(result, /does not resolve any request/);
  return result;
};

test('one proven shared response is injected once while every owner message stays ordered', t => {
  const reply = 'Synthetic provisional answer. '.repeat(24);
  const notes = ['Keep the pending approval.', 'Preserve the unresolved request.', 'Apply my corrected folder name.']
    .map(text => ({ at: 100, text, reply, replyId: 'shared-response' }));
  const actual = render(notes);
  const before = `[While you were busy, Noam received these quick replies. A quick reply does not resolve any request: review each original item against actual evidence, carry out instructions and answer uncovered questions. Avoid repeating an adequate answer.\n${notes.map(n => `- Noam: "${n.text}"\n  Quick reply: "${n.reply}"`).join('\n')}]\n\nCURRENT OWNER CORRECTION`;
  assert.equal(actual.split(reply).length - 1, 1);
  let previous = -1;
  for (const note of notes) {
    const index = actual.indexOf(note.text);
    assert.ok(index > previous);
    previous = index;
  }
  assert.match(actual, /Shared quick reply to these 3 messages/);
  assert.ok(Buffer.byteLength(actual) < Buffer.byteLength(before));
  t.diagnostic(`synthetic prompt bytes before=${Buffer.byteLength(before)} after=${Buffer.byteLength(actual)}; not measured token savings`);
});

test('legacy notes, different replies and distinct response identities never merge', () => {
  const reply = 'Same words do not prove the same answer.';
  for (const notes of [
    [{ text: 'Approval A', reply }, { text: 'Correction B', reply }],
    [{ text: 'Approval A', reply, replyId: 'a' }, { text: 'Correction B', reply, replyId: 'b' }],
    [{ text: 'Approval A', reply, replyId: '' }, { text: 'Correction B', reply, replyId: '' }],
  ]) assert.equal(render(notes).split(reply).length - 1, 2);
  const distinct = render([{ text: 'A', reply, replyId: 'a' }, { text: 'B', reply: 'Changed answer', replyId: 'a' }]);
  assert.ok(distinct.includes(reply));
  assert.ok(distinct.includes('Changed answer'));
  const separated = render([{ text: 'A', reply, replyId: 'a' }, { text: 'B', reply: 'Barrier' }, { text: 'C', reply, replyId: 'a' }]);
  assert.equal(separated.split(reply).length - 1, 2, 'never regroup across intervening context');
  assert.ok(separated.indexOf('Noam: "A"') < separated.indexOf('Barrier'));
  assert.ok(separated.indexOf('Barrier') < separated.indexOf('Noam: "C"'));
});

test('single legacy note retains the existing representation byte for byte', () => {
  const text = render([{ at: 1, text: 'Original words', reply: 'Original answer' }]);
  assert.ok(text.includes('- Noam: "Original words"\n  Quick reply: "Original answer"'));
  assert.doesNotMatch(text, /Shared quick reply/);
});

test('a tiny shared answer keeps the original format when grouping would grow the prompt', () => {
  const notes = [{ text: 'First', reply: 'OK', replyId: 'same' }, { text: 'Second', reply: 'OK', replyId: 'same' }];
  assert.equal(render(notes), render(notes.map(({ replyId, ...note }) => note)));
});

test('actual side batch persists shared response provenance across store recreation without resolving requests', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-side-context-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const reply = 'One provisional answer for the batch.';
  const bots = new Bots({ dir, side: async () => ({ text: `REPLY: ${reply}\nPASS_ON: no` }), run: async () => { throw Error('No main/provider run is allowed'); } });
  bots.available = () => true;
  bots.liveNow = () => new Set();
  bots.terminalDigest = () => '';
  const { bot } = bots.create({ name: 'Context fixture', cwd: dir });
  bots.update(bot.id, { notify: false });
  const entries = ['What is recorded?', 'Which result is missing?', 'What remains unverified?'].map((text, i) => {
    const message = bots.append(bot.id, { role: 'operator', text });
    return { text, msgId: message.id, at: i + 1, items: [] };
  });
  bots.running.set(bot.id, { task: 'Keep working', steps: [], said: [] });
  bots.sides.set(bot.id, { pending: [...entries], busy: false });
  await bots.sideLoop(bot.id);
  const original = bots.messages(bot.id);
  const side = original.find(message => message.side);
  assert.deepEqual(side.side.to, entries.map(entry => entry.msgId));
  const firstNotes = bots.read(bot.id).sideNotes;
  assert.equal(firstNotes.length, 3);
  assert.ok(firstNotes.every(note => note.replyId === side.id), 'each shared reply is bound to its durable chat record');
  const next = bots.append(bot.id, { role: 'operator', text: 'Keep the next approval separate.' });
  bots.sides.get(bot.id).pending.push({ text: next.text, msgId: next.id, at: 4, items: [] });
  await bots.sideLoop(bot.id);
  const afterSecondBatch = bots.messages(bot.id);
  const secondSide = afterSecondBatch.findLast(message => message.side);
  assert.notEqual(side.id, secondSide.id, 'identical response wording does not merge distinct batches');
  const recreated = new Bots({ dir });
  const notes = recreated.read(bot.id).sideNotes;
  assert.equal(notes.length, 4);
  assert.equal(notes.at(-1).replyId, secondSide.id);
  const prompt = recreated.withSideNotes(bot.id, 'Pending approval remains open.');
  assert.equal(prompt.split(reply).length - 1, 2);
  for (const entry of entries) assert.ok(prompt.includes(entry.text));
  assert.ok(prompt.includes(next.text));
  assert.deepEqual(recreated.messages(bot.id), afterSecondBatch, 'history is unchanged');
  assert.equal(recreated.read(bot.id).sideNotes, undefined);
});
