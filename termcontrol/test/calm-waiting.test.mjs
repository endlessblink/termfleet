// S2.161 design C (Noam's button, 7 Dec 2026 10:35, docs/design/system-notices-2026-12-06/after-c.html): "one thing at a time".
// Everything that waits for him in a bot chat lives in ONE place above the message box: at rest one quiet line, "2 מחכים לך";
// opened, ONE matter: one sentence, two buttons whose labels say the outcome, and "1 מתוך 2 · הבא › · פרטים · ✕". Matters are
// grouped before they are counted (two helpers asking the same start question are one; his held messages are one), and that one
// count is what the chat line, the card and the bots list show. System text in a Hebrew chat is Hebrew, worded by kind when drawn,
// old saved English rows too. The rows below are shaped like the ones saved in his real Income-Zen chat on 6 Dec.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bots, handoverText } from '../bridge/bots.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const load = async (file) => { try { return await import(file); } catch { return null; } };
const matters = await load('../app/waiting-matters.mjs');
const words = await load('../app/system-words.mjs');
const heldAll = await load('../bridge/held-all.mjs');
const INDEX = fs.readFileSync(path.join(HERE, '..', 'app', 'index.html'), 'utf8');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const visible = html => html.replace(/<div[^>]*\bhidden\b[^>]*>[\s\S]*?<\/div><\/div>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
const count = text => text.split(' ').filter(w => /[\p{L}\p{N}]/u.test(w)).length;
const NOW = Date.parse('2026-12-06T17:52:00Z');

const HIS = ['איפה הם? אני רוצה לראות את אישור העיצוב', 'עיצוב מזעזע', 'בוא נמשיך', 'עדיין ירוק מדי ולא נעים, תיצור כמה עיצובים ותן לי לבחור', 'תחקור אונליין אם צריך'];
const saved = () => {
  const rows = [];
  HIS.forEach((his, n) => {
    rows.push({ id: `own${n}`, role: 'operator', origin: 'owner', text: his, at: NOW - 9 * 3600_000 + n });
    rows.push({ id: `card${n}`, role: 'bot', text: '', at: NOW - 6 * 3600_000 + n, ownerHold: { version: 1, entryId: `e${n}`, messageId: `own${n}`, reason: 'changed', words: his },
      question: { text: `I could not start this message of yours: "${his}". The reason: it changed after it was saved, so it no longer matches what you sent. Nothing runs until you choose.`, options: ['Yes, send it anyway', 'No, drop it'], system: true } });
  });
  const trust = (id, label) => ({ id, role: 'terminal-ask', pane: `pane-${id}`, label, askId: `ask-${id}`, kind: 'permission', promptState: 'active', at: NOW - 129 * 60_000,
    text: 'Trust this folder?', detail: 'Folder: /home/noam/projects/income-zen.', options: [{ key: '1', label: 'Trust and continue' }, { key: '2', label: 'Back to Agent Command Center' }, { key: 'stop', label: 'Stop this helper' }] });
  rows.push(trust('t1', 'נועם: יותר ריווח. Own ONLY a NEW spaced preview copy in /home/noam/projects/income-zen'));
  rows.push(trust('t2', 'נועם: לא, הסגנון עדיין לא מתאים. וגם: אני לא אוהב את הסגנון '));
  rows.push({ id: 'r1', role: 'reminder', pane: 'pane-t1', card: 't1', at: NOW - 93 * 60_000, text: 'Still waiting for your answer after 36 minutes: terminal "נועם: יותר ריווח. Own ONLY a NEW spaced preview copy in /h" asks "Trust this folder?"' });
  rows.push({ id: 'old-err', role: 'error', at: NOW - 8 * 3600_000, text: 'TypeError: this.lastOwnerText is not a function' });
  rows.push({ id: 'b1', role: 'bot', text: 'הכנתי עותק חדש עם יותר ריווח.', at: NOW - 7 * 3600_000 });
  return rows;
};
const helperName = m => m.label.includes('ריווח') ? 'עותק תצוגה עם יותר ריווח' : 'סגנון אחר לתצוגה';

test('one home: his 6 Dec screen is 2 matters, one at a time, about 20 words and 2 buttons, all Hebrew', () => {
  assert.ok(matters, 'the one waiting home exists (app/waiting-matters.mjs)');
  const rows = saved(), list = matters.waitingMatters(rows);
  assert.equal(list.length, 2, `grouped before counted: ${JSON.stringify(list.map(m => m.kind))}`);
  assert.equal(visible(matters.restLineHtml(list.length, { he: true })), '◆ 2 מחכים לך ‹', 'at rest: one quiet line');
  const first = matters.sheetHtml(list, 0, { he: true, esc, name: helperName }), one = visible(first);
  assert.equal(one, '2 עוזרים מחכים לאישור שלך כדי להתחיל לאשר לשניהם לא עכשיו 1 מתוך 2 הבא › פרטים ✕');
  assert.equal((first.match(/class="wm-two"[\s\S]*?<\/div>/)[0].match(/<button/g) || []).length, 2, 'two buttons');
  assert.ok(count(one) <= 22, `about 20 words: ${count(one)}`);
  assert.equal(visible(matters.sheetHtml(list, 1, { he: true, esc })), '5 הודעות ישנות שלך לא נשלחו לבוט לשלוח את כולן לבטל את כולן 2 מתוך 2 ‹ הקודם פרטים ✕');
  const details = matters.sheetHtml(list, 1, { he: true, esc, details: true });
  for (const his of HIS) assert.ok(visible(details).includes(his.slice(0, 20)), `his own words are behind "פרטים": ${his}`);
  assert.match(visible(details), /פחות/);
  const helpers = matters.sheetHtml(list, 0, { he: true, esc, details: true, name: helperName });
  assert.match(visible(helpers), /עותק תצוגה עם יותר ריווח לעצור סגנון אחר לתצוגה לעצור/, 'each helper by its short name, and it can still be stopped');
  assert.ok(helpers.includes('data-wm-stop="t1"'));
  for (const html of [first, details, helpers]) assert.doesNotMatch(visible(html), /[A-Za-z]{3,}/, 'no English system text in the sheet');
  for (const id of ['r1', 'card0', 't1']) assert.equal(matters.timelineHidden(rows.find(m => m.id === id), rows), true, `${id} is drawn only in the one home, never in the conversation`);
  assert.equal(matters.timelineHidden(rows.find(m => m.id === 'b1'), rows), false, 'the bot answer stays');
  const answer = { id: 'a0', role: 'operator', text: 'No, drop it', answerTo: 'card0', questionAnswer: { kind: 'choice', optionId: 'card0:1' } };
  assert.equal(matters.timelineHidden(answer, [...rows, answer]), true, 'his answer to a held card is not drawn again as his English bubble');
  assert.equal(matters.timelineHidden(rows.find(m => m.id === 'own0'), rows), false, 'his own message stays');
});

test('system text in a Hebrew chat is Hebrew, worded by kind when drawn: activity steps, reminders, the held card, failures', () => {
  assert.ok(words, 'system text is worded by kind when drawn (app/system-words.mjs)');
  for (const [en, he] of [['Reading project files', 'קורא קבצי פרויקט'], ['Starting a terminal agent', 'פותח סוכן מסוף'], ['Running /bin/bash', 'מריץ פקודה'], ['Running check-release.mjs', 'מריץ check-release.mjs'], ['Checking something', 'בודק פרטים'], ["Waiting for a terminal agent's answer", 'מחכה לתשובה מסוכן מסוף']])
    assert.equal(words.activityWords(en, true), he, en);
  assert.equal(words.activityWords('Reading project files', false), 'Reading project files', 'an English chat keeps English');
  const rows = saved();
  for (const m of [rows.find(r => r.id === 'r1'), rows.find(r => r.id === 'card0'), { role: 'error', text: 'TypeError: this.lastOwnerText is not a function' }]) {
    const line = words.systemLine(m, true);
    assert.ok(line && /[֐-׿]/.test(line), `${m.role} has a Hebrew line`);
    assert.doesNotMatch(line.replace(/"[^"]*"/g, ''), /[A-Za-z]{3,}/, `${m.role}: no English outside his own quoted words: ${line}`);
  }
  assert.ok(INDEX.includes("from '/app/system-words.mjs'") && /activityWords\(/.test(INDEX), 'the chat draws activity steps through it');
});

test('an answer leaves a visible trace, and a red failure that is no longer true does not stay', () => {
  assert.ok(words, 'system text is worded by kind when drawn (app/system-words.mjs)');
  const rows = saved();
  assert.equal(words.staleFailure(rows.find(m => m.id === 'old-err'), rows), true, 'the bot answered after it: the failure is over');
  const fresh = [...rows, { id: 'new-err', role: 'error', at: NOW, text: 'Engine stopped' }];
  assert.equal(words.staleFailure(fresh.at(-1), fresh), false, 'a failure with nothing after it still shows');
  assert.match(words.askTrace({ id: 't1', text: 'Trust this folder?', kind: 'permission' }, { he: true, done: true, name: 'עותק תצוגה' }), /אישרת לעוזר "עותק תצוגה" להתחיל/);
  assert.match(words.askTrace({ id: 't1', settled: true, text: 'Trust this folder?', kind: 'permission' }, { he: true, name: 'עותק תצוגה' }), /העוזר "עותק תצוגה" כבר לא מחכה/);
  assert.match(words.heldTrace({ role: 'bot', ownerHold: { words: 'בוא נמשיך' }, question: {} }, { he: true, answer: 'Yes, send it anyway' }), /שלחת לבוט: "בוא נמשיך"/);
});

test('one count from one source: chat line, card and the bots list', async (t) => {
  assert.ok(matters, 'the one waiting home exists (app/waiting-matters.mjs)');
  const f = await fixture(t, 3);
  const summary = f.bots.summary(f.id), n = matters.waitingCount(f.bots.messages(f.id));
  assert.equal(n, 1, 'three held messages are one matter');
  assert.equal(summary.waitingCount, n, 'the bots list reads the same count the chat draws');
  const { collectWaiting } = await import('../bridge/waiting.mjs');
  assert.equal(collectWaiting({ bots: [summary] }).filter(i => i.go === `#bot:${f.id}`).length, n, '"מחכה לך" lists the same number for this bot');
  assert.match(INDEX, /waitingMatters\(/, 'the chat line and the card count the same list');
  assert.match(INDEX, /b\.waitingCount/, 'the bots list row shows the bridge count');
  assert.doesNotMatch(INDEX, /pinnedTermAsks\(data\.messages\)/, 'no second place pins terminal questions');
});

test('send all runs each held message exactly once, in the order he wrote them, and leaves one line', async (t) => {
  assert.ok(heldAll, 'send all / drop all exist (bridge/held-all.mjs)');
  const f = await fixture(t, 3), from = f.clock() - 1;
  const result = heldAll.answerAllHeld(f.bots, f.id, 'send');
  assert.equal(result.ok, true); assert.equal(result.count, 3);
  await f.settle();
  // What the bot was given as his words (the part of each turn before the bridge's own blocks; queued messages of his share a turn,
  // numbered in the order he wrote them).
  const given = f.calls.slice(1).map(text => String(text).split(/\[(?:Work Order|Your open requests|HELD DRAFT)/)[0]).join('\n');
  const at = f.texts.map(w => given.indexOf(w));
  assert.deepEqual(f.texts.map(w => given.split(w).length - 1), [1, 1, 1], `each given to the bot exactly once: ${given}`);
  assert.ok(at.every((p, i) => p >= 0 && (i === 0 || p > at[i - 1])), `in the order he wrote them: ${JSON.stringify(at)}`);
  assert.equal(matters.waitingCount(f.bots.messages(f.id)), 0, 'nothing is left waiting');
  const lines = f.lines(from).filter(l => /ההודעות/.test(l));
  assert.equal(lines.length, 1, `exactly one line: ${JSON.stringify(f.lines(from))}`);
  assert.match(lines[0], /3 ההודעות הישנות נשלחו לבוט/);
  const callsBefore = f.calls.length;
  assert.equal(heldAll.answerAllHeld(f.bots, f.id, 'send').count, 0, 'a second tap finds nothing to send'); await f.settle();
  assert.ok(f.calls.slice(callsBefore).every(text => !f.texts.some(w => String(text).split(/\[(?:Work Order|Your open requests|HELD DRAFT)/)[0].includes(w))), 'a second tap runs nothing again');
});

test('drop all runs nothing and leaves one line', async (t) => {
  assert.ok(heldAll, 'send all / drop all exist (bridge/held-all.mjs)');
  const f = await fixture(t, 3), from = f.clock() - 1;
  const result = heldAll.answerAllHeld(f.bots, f.id, 'drop');
  assert.equal(result.ok, true); assert.equal(result.count, 3);
  await f.settle();
  assert.equal(f.calls.length, 1, 'no held message ran');
  assert.equal(matters.waitingCount(f.bots.messages(f.id)), 0);
  const lines = f.lines(from);
  assert.equal(lines.length, 1, `exactly one line: ${JSON.stringify(lines)}`);
  assert.match(lines[0], /3 ההודעות הישנות בוטלו/);
});

test("drawing the one home never changes what the bot is given as history", async (t) => {
  assert.ok(matters && words, 'the one waiting home exists');
  const f = await fixture(t, 2), bots = f.bots, id = f.id;
  const botSide = () => JSON.stringify({ messages: bots.messages(id), view: bots.view(id).messages, handover: handoverText(bots.read(id), bots.messages(id), { gitState: null }) });
  const before = botSide();
  const rows = bots.view(id).messages, list = matters.waitingMatters(rows);
  matters.sheetHtml(list, 0, { he: true, esc, details: true }); matters.restLineHtml(list.length, { he: true });
  for (const m of rows) { words.systemLine(m, true); matters.timelineHidden(m, rows); }
  bots.summary(id);
  assert.equal(botSide(), before, "the bot's history is identical before and after the screen is drawn");
  assert.equal('waitingCount' in bots.view(id), false, 'the core chat read never carries the count');
});

// Real Bots, fake engine (no provider is ever called): one message runs, `n` more of his messages queue behind it and are held
// for his judgement (each changed after it was saved).
async function fixture(t, n) {
  const root = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'tf-calm-')), home = path.join(root, 'home');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [dir, file] of [['.claude', '.credentials.json'], ['.codex', 'auth.json']]) { fs.mkdirSync(path.join(home, dir), { recursive: true }); fs.writeFileSync(path.join(home, dir, file), '{}'); }
  const socket = path.join(root, 'daemon.sock'); fs.writeFileSync(socket, '');
  const bins = Object.fromEntries(['claude', 'codex'].map(provider => { const file = path.join(root, provider); fs.writeFileSync(file, '#!/bin/sh\nexit 91\n', { mode: 0o700 }); return [provider, file]; }));
  const calls = []; let release, clock = Date.now();
  const bots = new Bots({ dir: path.join(root, 'bots'), bins, checks: { home, socket }, fill: () => null, now: () => clock, contextTokens: () => 0, notify: () => {},
    run: async (runner, text) => { calls.push(text); if (calls.length === 1) return new Promise(resolve => { release = resolve; }); return { text: 'בוצע.' }; } });
  bots.codexHome = home; bots.requirementsDir = path.join(root, 'requirements');
  const { bot } = bots.create({ name: 'Calm fixture', cwd: root, provider: 'codex', fallback: 'none' });
  const initial = bots.read(bot.id); initial.sessions.codex = 'private-parent-session'; bots.write(initial);
  assert.equal(bots.send(bot.id, 'תבדוק את הקובץ הראשון.', { owner: true, sendId: 'first' }).ok, true);
  for (let i = 0; i < 100 && !release; i++) await pause(2);
  const texts = ['הודעה ישנה ראשונה שלי', 'הודעה ישנה שנייה שלי', 'הודעה ישנה שלישית שלי'].slice(0, n);
  for (const [i, his] of texts.entries()) {
    const sent = bots.send(bot.id, his, { owner: true, sendId: `held-${i}` }); assert.equal(sent.ok, true);
    bots.chat(bot.id).replace(sent.message.id, row => ({ ...row, text: `${his} (שונה)` }));
  }
  const wait = async () => { for (let i = 0; i < 400 && bots.running.has(bot.id); i++) await pause(2); };
  const sweep = async () => { for (let step = 0; step < 4; step++) { bots.kick(bot.id); await pause(5); await wait(); clock += 2 * 60_000; } };
  release({ text: 'הקובץ הראשון נבדק.' }); await pause(5); await wait(); await sweep();
  assert.equal(calls.length, 1, 'no held message has run');
  assert.equal(bots.messages(bot.id).filter(m => m.ownerHold && m.question).length, n, 'one held card per message');
  return { bots, id: bot.id, calls, texts, clock: () => clock, settle: async () => { for (let i = 0; i < 6; i++) { bots.kick(bot.id); await pause(8); await wait(); } },
    lines: at => bots.messages(bot.id).filter(m => m.at >= at && m.role === 'note').map(m => String(m.text || '')) };
}
