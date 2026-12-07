import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { HAND_OFF_BOUND_MS } from '../bridge/hand-offs.mjs';
import * as questionView from '../bridge/question-view.mjs';
import * as botRun from '../bridge/bot-run.mjs';
import { parseQuestion } from '../bridge/bot-questions.mjs';
import { parseChecklist } from '../bridge/bot-checklist.mjs';
import { takeDoneBlock } from '../bridge/reply-contract.mjs';
import { takeDoneWhen, takeOrderDone } from '../bridge/work-order.mjs';
import { internalMessageHtml } from '../app/internal-message.mjs';
import { useDirectFolderAnswers } from './fixtures/direct-folder-answers.mjs';
useDirectFolderAnswers(); // S2.164: these tests check the link and picture rules; see the fixture

test('handOffs.sweep() never declares an agent lost before a result when a helperObservation already arrived for that pane', (t) => {
  const root = fs.mkdtempSync('/tmp/tf-handoff-result-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let clock = 1_796_470_000_000;
  const bots = new Bots({
    dir: path.join(root, 'bots'),
    now: () => clock,
    fill: () => null,
    contextTokens: () => 0,
    notify: () => {},
  });
  const { bot } = bots.create({ name: 'Income-Zen', cwd: root, provider: 'codex', fallback: 'claude' });
  bots.append(bot.id, { role: 'operator', origin: 'owner', text: 'עיצוב כהה ונקי' });
  const pane = 'terminal-tab-pane1';
  const entry = bots.handOffs.begin(bot.id, { state: 'working', pane, task: 'עיצוב כהה ונקי', at: clock });

  // First sweep registers the open hand-off.
  bots.handOffs.sweep(bot.id, { panes: [], available: true, now: clock, stateOf: () => 'closed' });

  // 9 minutes later, the helper delivers a helperObservation report for that pane.
  clock += 9 * 60_000;
  bots.append(bot.id, {
    id: 'helper-observation-evt1',
    at: clock,
    role: 'event',
    text: 'הכנתי ובדקתי שלוש פריסות כהות.',
    from: { kind: 'agent', id: pane, name: 'Helper' },
    helperObservation: { version: 1, eventId: 'evt1', resultDigest: 'abc', language: 'he', questionIds: [] },
  });

  // 35 minutes later, the pane is closed and the watchdog sweeps.
  clock += HAND_OFF_BOUND_MS + 5 * 60_000;
  bots.handOffs.sweep(bot.id, { panes: [], available: true, now: clock, stateOf: () => 'closed' });

  const lostMessages = bots.messages(bot.id).filter((m) => m.role === 'bot' && /איבדתי את הסוכן|lost the agent/i.test(m.text));
  assert.deepEqual(lostMessages, [], 'must not emit a false lost-agent message when a result already arrived');
  const updated = bots.handOffs.all(bot.id).find((e) => e.id === entry.id);
  assert.equal(updated.state, 'finished');
});

test('rewriteLocalViewLinks converts local preview markdown links to signed /view/ links and internalMessageHtml renders them clickable', (t) => {
  const root = fs.mkdtempSync('/tmp/tf-view-link-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const preview = path.join(root, 'design-preview-2026-12-05.html');
  const spacedDir = path.join(root, 'MY PROJECTS', 'Book For (not) Kids');
  fs.mkdirSync(spacedDir, { recursive: true });
  const spacedImg = path.join(spacedDir, 'page 1.png');
  fs.writeFileSync(preview, '<!doctype html><h1>Preview</h1>');
  fs.writeFileSync(spacedImg, 'png');
  const key = Buffer.from('0123456789abcdef0123456789abcdef');

  assert.equal(typeof questionView.rewriteLocalViewLinks, 'function');
  const rawText = `הכנתי פריסה. [פתח את התצוגה המקדימה](${preview}) וגם [איור שמור](<${spacedImg}>) וגם [מסוכן](javascript:alert(1))`;
  const rewritten = questionView.rewriteLocalViewLinks(rawText, { roots: [root], key });
  assert.match(rewritten, /\[פתח את התצוגה המקדימה\]\(\/view\/[A-Za-z0-9_-]{22}\/[A-Za-z0-9_-]+\/design-preview-2026-12-05\.html\)/);
  assert.match(rewritten, /\[איור שמור\]\(\/view\/[A-Za-z0-9_-]{22}\/[A-Za-z0-9_-]+\/page%201\.png\)/);

  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const eventId = 'a'.repeat(64);
  const html = internalMessageHtml({
    id: `helper-observation-${eventId}`,
    role: 'event',
    text: rawText,
    viewText: rewritten,
    from: { kind: 'agent', id: 'pane-1', name: 'Helper' },
    helperObservation: {
      version: 1,
      eventId,
      resultDigest: 'b'.repeat(64),
      parentIdentity: { generationId: 'gen-1', ownerMessageId: 'msg-1', provider: 'codex' },
      questionIds: ['q-1'],
      language: 'he',
      truncated: false,
    },
  }, { esc, ui: (_en, he) => he, when: '13:44' });

  assert.match(html, /<a class="msg-link" href="\/view\/[^"]+\/design-preview-2026-12-05\.html" target="_blank" rel="noopener noreferrer">פתח את התצוגה המקדימה<\/a>/);
  assert.doesNotMatch(html, /href="javascript:/i);
});

test('handOffs.sweep() settles an unsettled asked hand-off quietly when the bot already delivered a later reply with results', (t) => {
  const root = fs.mkdtempSync('/tmp/tf-handoff-asked-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let clock = 1_796_474_796_000;
  const bots = new Bots({
    dir: path.join(root, 'bots'),
    now: () => clock,
    fill: () => null,
    contextTokens: () => 0,
    notify: () => {},
  });
  const { bot } = bots.create({ name: 'Income-Zen', cwd: root, provider: 'codex', fallback: 'claude' });
  const owner = bots.append(bot.id, { role: 'operator', origin: 'owner', text: 'יותר ריווח' });
  // Unsettled asked hand-off (pane never recorded on the hand-off row, exact ריווח נעים case).
  const entry = bots.handOffs.begin(bot.id, {
    state: 'asked',
    kind: 'new',
    startId: 'start-1',
    task: 'ריווח נעים',
    for: { kind: 'message', of: owner.id },
    at: clock,
  });

  bots.handOffs.sweep(bot.id, { panes: [], available: true, now: clock, stateOf: () => 'closed' });

  // 25 minutes later, the bot already replied with screenshots and a question card.
  clock += 25 * 60_000;
  bots.append(bot.id, {
    role: 'bot',
    at: clock,
    answered: clock - 10_000,
    text: 'הנה תמונת החודש עם יותר ריווח.',
    question: { text: 'הריווח הזה מתאים?', options: ['כן, להחיל', 'עוד יותר ריווח'] },
  });

  // 45 minutes later, sweep runs — must NOT emit a false "lost the agent" message.
  clock += HAND_OFF_BOUND_MS + 15 * 60_000;
  bots.handOffs.sweep(bot.id, { panes: [], available: true, now: clock, stateOf: () => 'closed' });

  const lostMessages = bots.messages(bot.id).filter((m) => m.role === 'bot' && /איבדתי את הסוכן|lost the agent/i.test(m.text));
  assert.deepEqual(lostMessages, [], 'must not emit a false lost-agent message after the bot already answered with results');
  const updated = bots.handOffs.all(bot.id).find((e) => e.id === entry.id);
  assert.equal(updated.state, 'lost');
  assert.equal(updated.quiet, true);
});

test('parseQuestion and parseChecklist never leak raw [question]/[/question] or [checklist]/[/checklist] tags into chat text', () => {
  const oneOption = [
    'בדיקת תיעוד האישור חסומה.',
    '',
    '[question]',
    'אפשר לפתוח גישת קריאה?',
    '- הרצתי, המשך לבדיקה',
    '[/question]',
    '',
    'אין צורך לאשר שוב את האיור.',
  ].join('\n');
  const q = parseQuestion(oneOption);
  assert.equal(q.question, null);
  assert.doesNotMatch(q.text, /\[\/?question\]/i, 'raw [question]/[/question] markup must not leak into chat');
  assert.match(q.text, /אפשר לפתוח גישת קריאה\?/);
  assert.match(q.text, /הרצתי, המשך לבדיקה/);

  const emptyChecklist = 'הקדמה\n\n[checklist]\nכותרת בלי שורות\n[/checklist]\n\nהמשך';
  const c = parseChecklist(emptyChecklist);
  assert.equal(c.checklist, null);
  assert.doesNotMatch(c.text, /\[\/?checklist\]/i, 'raw [checklist]/[/checklist] markup must not leak into chat');
  assert.match(c.text, /כותרת בלי שורות/);
});

test('takeDoneBlock, takeDoneWhen, and takeOrderDone strip repeated or stray protocol tags without leaking markup', () => {
  const doneRes = takeDoneBlock('הכל בוצע.\n[done: R-101]\n[done: R-102]');
  assert.deepEqual(doneRes.ids, ['R-101', 'R-102']);
  assert.doesNotMatch(doneRes.text, /\[done:/i);

  const dwRes = takeDoneWhen('סיכום\n[done-when]\n[/done-when]\nהמשך');
  assert.doesNotMatch(dwRes.text, /\[\/?done-when\]/i);

  const odRes = takeOrderDone('הסתיים.\n[order-done]\n[order-done]');
  assert.equal(odRes.done, true);
  assert.doesNotMatch(odRes.text, /\[order-done\]/i);
});

test('isAuthError and formatAuthError detect OAuth expiry and format clear Hebrew guidance', () => {
  assert.equal(typeof botRun.isAuthError, 'function');
  assert.equal(botRun.isAuthError('Failed to authenticate: OAuth session expired and could not be refreshed'), true);
  assert.equal(botRun.isAuthError('401 Unauthorized: refresh_token expired'), true);
  assert.equal(botRun.isAuthError('Normal reply text'), false);
  const he = botRun.formatAuthError('claude', true);
  assert.match(he, /פג תוקף ההתחברות ל־Claude/);
});
