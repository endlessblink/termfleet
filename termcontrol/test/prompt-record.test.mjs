// Noam 2026-11-02 (structural plan step 2, S2.22 part a): every prompt a bot is sent is recorded, so the one-prompt-builder refactor can be proven identical on REAL turns instead of trusted.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { Bots } from '../bridge/bots.mjs';
import { recordPrompt, readPrompts } from '../bridge/prompt-record.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
test('recordPrompt keeps text and hash, and only the newest 200', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-pr-'));
  for (let i = 0; i < 205; i++) recordPrompt(dir, { turnId: `t${i}`, text: `prompt ${i}`, at: i });
  const rows = readPrompts(dir);
  assert.equal(rows.length, 200); assert.equal(rows[0].turnId, 't5'); assert.equal(rows.at(-1).sha256, crypto.createHash('sha256').update('prompt 204').digest('hex'));
});
test('a real bot turn records exactly the text it sent to the model', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-pr-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}'); fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}'); fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const sent = [];
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-pr-bots-')), notify: () => {}, run: async (r, t) => { sent.push(String(t)); return { text: 'ok' }; } });
  const { bot } = bots.create({ name: 'Recorded', cwd: os.tmpdir() });
  bots.send(bot.id, 'install the faster search and get me the results', { owner: true });
  for (let i = 0; i < 600 && (bots.running.has(bot.id) || !sent.length); i++) await wait(5);
  await wait(30);
  const rows = readPrompts(bots.folder(bot.id));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].text, sent[0]);
  // S2.22: the recorded section offsets cut the prompt back into its named pieces, which rebuild the exact text; the memory card and handover are kept beside it.
  const { sections, extras } = rows[0];
  assert.ok(Array.isArray(sections) && sections[0].name === 'message' && sections[0].from === 0, 'a turn records its section starts');
  assert.ok(sections.every((x, i) => i === 0 || x.from >= sections[i - 1].from), 'section starts never go backwards');
  const pieces = sections.map((x, i) => rows[0].text.slice(x.from, sections[i + 1]?.from ?? rows[0].text.length));
  assert.equal(pieces.join(''), rows[0].text);
  assert.ok(extras && 'card' in extras && 'handover' in extras, 'the separately sent inputs are recorded');
});
test('rows recorded before sections existed still read back, and a recorded row carries sections only when given', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-pr2-'));
  recordPrompt(dir, { turnId: 'old', text: 'plain' });
  recordPrompt(dir, { turnId: 'new', text: 'ab', sections: [{ name: 'message', from: 0 }], extras: { card: 'c', handover: 'h' } });
  const [old, fresh] = readPrompts(dir);
  assert.equal('sections' in old, false); assert.deepEqual(fresh.sections, [{ name: 'message', from: 0 }]); assert.deepEqual(fresh.extras, { card: 'c', handover: 'h' });
});
