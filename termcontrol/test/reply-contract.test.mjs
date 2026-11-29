// Noam 2026-11-01 (R-21626): "still too long, not structured, mixes english and hebrew for no reason".
import test from 'node:test';
import assert from 'node:assert/strict';
import { replyHint, replyProblem, stripCockpitLines } from '../bridge/reply-contract.mjs';
const he = 'אני רוצה שהתיקון יהיה בפרודקשן';
const long = Array.from({ length: 140 }, (_, i) => 'מילה' + i).join(' ');

test('every turn is told the contract in Noam\'s language', () => {
  // S2.97: one answer shape in every language: what it is about first, then Done / Not done / Needs you.
  assert.match(replyHint(he), /Hebrew[\s\S]*על מה[\s\S]*בוצע[\s\S]*לא בוצע[\s\S]*צריך אותך/);
  assert.equal(replyHint('please fix this today'), '');
  assert.equal(replyHint('ok'), '');
});

test('too long, English labels in Hebrew, and the wrong language are each a problem; a short Hebrew reply is not', () => {
  assert.equal(replyProblem(he, long)?.kind, 'long');
  assert.equal(replyProblem(he, 'התיקון עלה לאתר ונבדק. Try: פתחו את הקישור https://example.com/x')?.kind, 'labels');
  assert.equal(replyProblem(he, 'The website agent is working on this now. It is checking the site and both domains and the redirects.')?.kind, 'language');
  assert.equal(replyProblem(he, 'התיקון עלה לאתר. הבדיקה שלי עברה. אפשר לפתוח את https://example.com/x'), null);
});

test('cockpit Goal/Task lines never reach the chat', () => {
  assert.equal(stripCockpitLines('אני בודק עכשיו את הפרסום. Goal: לתקן את הקישורים. Task: מאמת.'), 'אני בודק עכשיו את הפרסום.');
  assert.equal(stripCockpitLines('Plain text'), 'Plain text');
});

test('internal ids and hashes in a reply are a problem; plain words and links are not', () => {
  assert.equal(replyProblem(he, 'בטרמינל pc-helper שמזוהה ב־bc35aa91-a3e מופיעה השאלה.')?.kind, 'ids');
  assert.equal(replyProblem(he, 'התיקון בקומיט 5859a2e9 עבר בדיקה.')?.kind, 'ids');
  assert.equal(replyProblem(he, 'התיקון עלה. פתחו https://example.com/a/5859a2e9ff12 כדי לראות.'), null);
  assert.equal(replyProblem(he, 'הסוכן של האתר סיים והכול נבדק.'), null);
});

test('the fresh-start note is logged, not printed into the chat', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /append\(id, \{ role: 'system', text: languageOf\([^)]*\)[^\n]*התחלתי שיחה חדשה/);
  assert.match(src, /fresh-start\.log/);
});

test('talk about the tracking system failing is a problem; the prompt names one way to close requests', async () => {
  assert.equal(replyProblem(he, 'התשובה ניתנה, אבל מערכת המעקב שוב סירבה לשמור אותה בגלל תקלה בכתיבה.')?.kind, 'plumbing');
  assert.equal(replyProblem('hello how is it going today', 'The request could not be saved to the tracking system.')?.kind, 'plumbing');
  const fs = await import('node:fs');
  assert.match(fs.readFileSync(new URL('../bridge/bot-run.mjs', import.meta.url), 'utf8'), /Do not run `termfleet-asks answered`/);
});

test('sending Noam on a terminal errand is a problem; plain status is not', () => {
  assert.equal(replyProblem('what is going on with the cleanup today', 'Waiting for you to open Sessions → pc-helper, as described above.')?.kind, 'errand');
  assert.equal(replyProblem(he, 'פתח את הטרמינל pc-helper ולחץ Enter.')?.kind, 'errand');
  assert.equal(replyProblem('what is going on with the cleanup today', 'The helper is listing what is on your disk. Nothing is deleted. I will tell you when the list is ready.'), null);
});

test('the standing rules ask for plain words, naming his request first, and no errands', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../bridge/bot-run.mjs', import.meta.url), 'utf8');
  assert.match(src, /not technical[\s\S]*naming which of his requests/);
  assert.match(src, /Never send Noam to open, click or press anything/);
});

test('announcing a finished result without giving it is a problem; giving it is not', () => {
  assert.equal(replyProblem('eta now?', 'No further wait for the first results - the review has returned. Some folder sizes are still partial; nothing was deleted.')?.kind, 'empty');
  assert.equal(replyProblem('eta now?', 'The review has returned. Biggest folders: Videos 410 GB, Games 220 GB, Projects 95 GB. Nothing was deleted.'), null);
  assert.equal(replyProblem('eta now?', 'הסקירה חזרה, אבל לא אמרתי מה בה.')?.kind, 'empty');
  assert.equal(replyProblem('eta now?', 'It is still running; about 8 minutes left.'), null);
});
test('the finished-agent wake asks for the findings themselves', async () => {
  const fs = await import('node:fs');
  assert.match(fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8'), /The findings themselves go under Done/);
});

test('a prompt for outside use must be a copy-ready fenced block', async () => {
  const prose = 'The review is not done. Research prompt: "How can I quickly scan a large Linux home folder and show the biggest space users?" Use the findings next.';
  assert.equal(replyProblem('give me a prompt I can research with', prose)?.kind, 'prompt');
  const fenced = 'This prompt is for outside research:\n\n```\nHow can I quickly scan a large Linux home folder and show the biggest space users without deleting anything?\n```\n\nPaste the answer back here.';
  assert.equal(replyProblem('give me a prompt I can research with', fenced), null);
  const fs = await import('node:fs');
  assert.match(fs.readFileSync(new URL('../bridge/bot-run.mjs', import.meta.url), 'utf8'), /one fenced markdown block \(three backticks\)/);
});

test('a blocked step that lets the old way carry on is a problem; stopping to ask is not', () => {
  const silent = 'The faster tool is not installed: its download was blocked because it needs a temporary folder. The current scan can continue meanwhile.';
  assert.equal(replyProblem('install the faster search and get me the results', silent)?.kind, 'blocked');
  assert.equal(replyProblem('install the faster search and get me the results', 'The install is blocked: it needs a temporary folder. I stopped the old scan.'), null);
});

test('a block first looks for a way around inside what is allowed, then asks', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../bridge/bot-run.mjs', import.meta.url), 'utf8');
  assert.match(src, /first look for a way around it inside what you may already use/);
  assert.match(replyProblem('install the faster search and get me the results', 'The install was blocked because it needs a temp folder. The current scan can continue.').instruction, /First look for a way around the block/);
});

test('"press Allow" with no folder card, or an internal status word, is held (Noam 9 Nov, R-25939/R-25941)', async () => {
  const { replyProblem } = await import('../bridge/reply-contract.mjs');
  const real = 'האישור שלך התקבל. הסקיל שמור.\nלחץ Allow כדי שאשלים את ההוספה. מצב: manual_action_required.';
  assert.equal(replyProblem('כן', real, { running: 0 })?.kind, 'dead-allow');
  assert.equal(replyProblem('yes', 'Saved. Click Allow so I can finish.', { running: 0 })?.kind, 'dead-allow');
  assert.equal(replyProblem('yes', 'I need the folder.\n[access: /home/x/skills]', { running: 0 })?.kind ?? null, null);
  assert.equal(replyProblem('yes', 'Done. The report is at /home/x/my_report_final.md', { running: 0 })?.kind ?? null, null);
});

test('a line that is only a status token is removed from the shown reply, and in_progress counts as an internal word (Noam R-25975)', async () => {
  const { stripCockpitLines, replyProblem: problem } = await import('../bridge/reply-contract.mjs');
  assert.equal(stripCockpitLines('Claude has closed.\n\nin_progress\n\nNext I reopen it.'), 'Claude has closed.\n\n\n\nNext I reopen it.');
  assert.equal(problem('yes', 'Blocked. Status is in_progress now.', { running: 0 })?.kind, 'dead-allow');
  assert.equal(problem('yes', 'Done. See `in_progress` in the code.', { running: 0 })?.kind ?? null, null);
});

test('a helper status word inside a sentence is removed from the shown reply; code and ordinary words stay (pc-helper 10 Nov 08:33)', async () => {
  const { stripCockpitLines } = await import('../bridge/reply-contract.mjs');
  assert.equal(stripCockpitLines('Claude is running.\n\n**Next steps — manual_action_required:** confirm whether that notice remains.'), 'Claude is running.\n\n**Next steps:** confirm whether that notice remains.');
  assert.equal(stripCockpitLines('The move is done. Status: `manual_action_required`.'), 'The move is done. Status:.');
  assert.equal(stripCockpitLines('It is waiting (needs_approval) for you.'), 'It is waiting for you.');
  assert.equal(stripCockpitLines('Run this:\n```\necho manual_action_required\n```'), 'Run this:\n```\necho manual_action_required\n```', 'code is never touched');
  assert.equal(stripCockpitLines('The file_name and user_id fields are fine.'), 'The file_name and user_id fields are fine.', 'only the status vocabulary goes');
});

test('a question card in English for a Hebrew chat is a problem; a Hebrew card, or an English chat, is not (Noam R-26015)', async () => {
  const { questionLanguageProblem } = await import('../bridge/reply-contract.mjs');
  const english = { text: 'How serious should the injuries be? I recommend visible pain and exhaustion, without graphic gore.', options: ['Pain and exhaustion, no graphic gore', 'Bloody and brutal, with lasting injuries', 'Light injuries and quick recovery'] };
  assert.equal(questionLanguageProblem('כן, מכות ומשקל אמינים ושימוש יצירתי בסביבה', english)?.kind, 'card-language');
  assert.equal(questionLanguageProblem('כן, מכות ומשקל אמינים', { text: 'כמה חמורות הפציעות צריכות להיות?', options: ['כאב ותשישות, בלי דם', 'אכזרי ועקוב מדם'] }), null);
  assert.equal(questionLanguageProblem('yes, make it believable', english), null);
  assert.equal(questionLanguageProblem('כן', null), null);
});

// Noam R-26153/R-26154 (10 Nov, pc-helper's report): "I have no clue what this is about and I must know always".
test('every answer is told one shape: what it is about first, then Done / Not done / Needs you, in plain words; a too-long reply is sent back to that shape', async () => {
  const { ANSWER_SHAPE } = await import('../bridge/reply-contract.mjs');
  const fs = await import('node:fs');
  for (const lang of ['en', 'he']) assert.ok(ANSWER_SHAPE[lang].length > 100);
  assert.match(ANSWER_SHAPE.en, /Line 1 says what this is about/);
  assert.match(ANSWER_SHAPE.en, /no technical terms/);
  assert.match(fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8'), /Host reporting obligation\][\s\S]{0,300}\$\{ANSWER_SHAPE\.en\}/, 'a helper report is told the same shape');
  const long = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ') + '.';
  const { replyProblem: check } = await import('../bridge/reply-contract.mjs');
  assert.match(check('tell me', long)?.instruction || '', /what this is about/);
});

test('S2.97: technical verification jargon in bot/helper reports is caught and sent back for plain words', () => {
  const hit = replyProblem('status?', 'About: updating Claude\nDone: installation evidence collected; adoption remains unverified.');
  assert.equal(hit?.kind, 'jargon');
  const clean = replyProblem('status?', 'About: updating Claude\nDone: updated Claude to the latest version.\nNext: nothing needed from you.');
  assert.equal(clean, null);
});
