// TF-220 / manager R-35009: a terminal's question reaches Noam in his language. The bot rewrites it through a reply-contract field
// tied to the ask id, with the same number of choices; the stored rewrite keeps the terminal's own choice keys, so an answer still
// presses the terminal's real choice. A rewrite with a different count or an unknown ask id is refused and changes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { takeAskRewrite, askRewritePatch } from '../bridge/ask-rewrite.mjs';
import { Bots } from '../bridge/bots.mjs';

const ask = { id: 'ta1', role: 'terminal-ask', askId: 'a1', kind: 'question', pane: 'terminal-x', promptState: 'active', text: 'The approved animation is recovered, but its original drawing strip was not found. Use it as a base?',
  options: [{ key: '1', label: 'Yes, prepare a replacement drawing from it.' }, { key: '2', label: 'No, keep looking for the original strip.' }] };
const reply = 'מעביר לך את השאלה.\n\n[ask-rewrite: a1]\nההנפשה נמצאה בלי הציור המקורי. להכין ציור חלופי?\n- כן, להכין חלופי\n- לא, אמצא את המקורי\n[/ask-rewrite]';

test('the rewrite block leaves the reply and is read with its ask id, question and choices', () => {
  const out = takeAskRewrite(reply);
  assert.equal(out.text, 'מעביר לך את השאלה.');
  assert.deepEqual(out.rewrites, [{ askId: 'a1', question: 'ההנפשה נמצאה בלי הציור המקורי. להכין ציור חלופי?', choices: ['כן, להכין חלופי', 'לא, אמצא את המקורי'] }]);
  assert.deepEqual(takeAskRewrite('no block').rewrites, []);
});

test('a rewrite is stored only for the open ask with that id and the same number of choices, keeping the terminal\'s keys', () => {
  const [rw] = takeAskRewrite(reply).rewrites;
  assert.deepEqual(askRewritePatch([ask], rw), { id: 'ta1', patch: { rewrite: { text: 'ההנפשה נמצאה בלי הציור המקורי. להכין ציור חלופי?', options: [{ key: '1', label: 'כן, להכין חלופי' }, { key: '2', label: 'לא, אמצא את המקורי' }] } } });
  assert.equal(askRewritePatch([ask], { ...rw, choices: ['רק אחת'] }), null, 'a different number of choices is refused');
  assert.equal(askRewritePatch([ask], { ...rw, askId: 'zz' }), null, 'an unknown ask id is refused');
  assert.equal(askRewritePatch([{ ...ask, settled: true }], rw), null, 'a settled ask is not rewritten');
});

test('a bot reply carrying the block stores the rewrite on that terminal question and leaves the rest of the reply', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-rewrite-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}'); fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}'); fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  let replies = 0;
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-rewrite-bots-')), notify: () => {}, run: async () => { replies++; return { text: reply }; } });
  const { bot } = bots.create({ name: 'Coach', cwd: os.tmpdir() });
  bots.append(bot.id, { ...ask, id: undefined, at: Date.now() });
  bots.send(bot.id, 'שלום', { owner: true });
  for (let i = 0; i < 1600 && (bots.running.has(bot.id) || !replies); i++) await new Promise((r) => setTimeout(r, 5));
  const row = bots.messages(bot.id).find((m) => m.role === 'terminal-ask');
  assert.equal(row.rewrite?.text, 'ההנפשה נמצאה בלי הציור המקורי. להכין ציור חלופי?');
  assert.deepEqual(row.rewrite?.options?.map((o) => o.key), ['1', '2']);
  const shown = bots.messages(bot.id).filter((m) => m.role === 'bot').map((m) => m.text).join('\n');
  assert.doesNotMatch(shown, /ask-rewrite/, 'the block never shows in the chat');
});

test('the bot is asked for the rewrite when a terminal question arrives, and the row carries the helper\'s card name', () => {
  const src = fs.readFileSync(new URL('../bridge/bot-events.mjs', import.meta.url), 'utf8');
  assert.match(src, /\[ask-rewrite: \$\{ask\.id\}\]/, 'the wake names the contract with the ask id');
  assert.match(src, /cardName: cardNameOf\(pane\)/, 'the stored row carries the helper\'s card name');
});
