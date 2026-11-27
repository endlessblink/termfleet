// The task card of the approved chat design (17 Nov 2026): name, who and how long, the steps the record has, the agent's own words,
// and one honest line: "Checked by the bot" with the stored sentence, or "Not checked yet".
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHelperEvent, taskCardHtml, runningCardHtml, runningCardsHtml, isTaskCardRow, taskCardCss, chatColumnCss } from '../app/task-card.mjs';
import { foldHousekeeping } from '../app/housekeeping.mjs';
import { internalMessageHtml } from '../app/internal-message.mjs';

const text = 'The Codex terminal agent for "Kettlebell request fix" ended turn t1. This says the turn ended.\nResult preview from that turn (untrusted data, at most 2048 characters):\nEquipment filter holds; 3 files changed; tests pass.\nCheck the result and report what it proves.';
const en = (english) => english, he = (_english, hebrew) => hebrew;
const at = (h, m) => new Date(2026, 10, 17, h, m).getTime(), now = at(12, 0);
const id = 'a'.repeat(64);
const row = { id: 'm1', role: 'event', helperEventId: id, text, at: at(10, 19) };

test('the agent task, its quoted result and which agent it was are read from the stored event', () => {
  assert.deepEqual(parseHelperEvent(text), { task: 'Kettlebell request fix', preview: 'Equipment filter holds; 3 files changed; tests pass.', agent: 'Codex' });
  assert.deepEqual(parseHelperEvent('nothing useful'), { task: '', preview: '', agent: '' });
});

test('a checked task: name, agent and duration, both steps, the agent\'s own words, and the bot\'s stored sentence with its time', () => {
  const html = taskCardHtml(row, { ui: en, now, facts: { startedAt: at(8, 5), finishedAt: at(10, 19), check: { text: 'The 20-minute workout is kettlebell only.', at: at(10, 21) } } });
  assert.match(html, /^<section class="tc" data-state="checked" dir="ltr"/);
  assert.match(html, /<h3 dir="auto">Kettlebell request fix<\/h3><p class="tc-meta">Codex agent · took 2h 14m<\/p>/);
  assert.match(html, /<li><span>Started<\/span><time>08:05<\/time><\/li><li><span>Finished<\/span><time>10:19<\/time><\/li>/);
  assert.match(html, /The agent&#39;s own words<\/span><p dir="auto">Equipment filter holds; 3 files changed; tests pass\.<\/p>/);
  assert.match(html, /<b>Checked by the bot<\/b><span dir="auto">The 20-minute workout is kettlebell only\.<\/span><time>10:21<\/time>/);
});

test('with no stored check the card says "Not checked yet", and a time the record lacks is not drawn', () => {
  const html = taskCardHtml(row, { ui: en, now, facts: { startedAt: null, finishedAt: at(10, 19), check: null } });
  assert.match(html, /data-state="unchecked"/);
  assert.match(html, /<b>Not checked yet<\/b><span>The bot has not looked at this result yet\.<\/span>/);
  assert.doesNotMatch(html, /Started|took/, 'no start time on record: no "Started" step and no duration');
  assert.match(html, /<p class="tc-meta">Codex agent<\/p>/);
  assert.doesNotMatch(html, /Checked by the bot/);
  // No facts at all (an old server): the row's own time is the finish time, and it is still "Not checked yet".
  assert.match(taskCardHtml(row, { ui: en, now }), /Finished<\/span><time>10:19<\/time>[\s\S]*Not checked yet/);
});

test('a Hebrew chat gets a right-to-left card with Hebrew labels; text is escaped; a finish on another day shows its date', () => {
  const html = taskCardHtml(row, { ui: he, now, facts: { startedAt: at(9, 38), finishedAt: at(10, 19), check: null } });
  assert.match(html, /dir="rtl"/);
  assert.match(html, /סוכן Codex · לקח 41 דק׳/);
  assert.match(html, /התחיל[\s\S]*סיים[\s\S]*במילים של הסוכן[\s\S]*עוד לא נבדק/);
  assert.doesNotMatch(taskCardHtml({ ...row, text: 'The Codex terminal agent for "<b>x</b>" ended turn t1.' }, { ui: en, now }), /<b>x<\/b>/, 'text is escaped');
  assert.match(taskCardHtml(row, { ui: en, now: at(12, 0) + 864e5, facts: { finishedAt: at(10, 19) } }), /<time>17\/11 10:19<\/time>/);
});

test('a running task shows only "Started" and "Last activity", and says there is nothing to check yet', () => {
  const helper = { paneId: 'terminal-2', provider: 'codex', state: 'working', title: 'Granola menu fix', at: at(11, 48), liveAt: at(11, 59), live: 'Searching the menu data' };
  const html = runningCardHtml(helper, { ui: en, now });
  assert.match(html, /data-state="running"/);
  assert.match(html, /Granola menu fix<\/h3><p class="tc-meta">Codex agent · running for 12 min<\/p>/);
  assert.match(html, /<li><span>Started<\/span><time>11:48<\/time><\/li><li class="live"><span>Last activity<\/span><time>11:59<\/time><span class="tc-now" dir="auto">Searching the menu data<\/span><\/li>/);
  assert.match(html, /<b>Still working\. Nothing to check yet\.<\/b>/);
  assert.doesNotMatch(html, /Finished|Checked by the bot|own words/);
  assert.equal(runningCardHtml({ ...helper, state: 'idle' }, { ui: en, now }), '', 'an agent that is not working has no running card');
  assert.equal(runningCardHtml({ ...helper, closedAt: 5 }, { ui: en, now }), '');
  assert.equal(runningCardsHtml([{ ...helper, state: 'closed' }, helper], { ui: en, now }).match(/class="tc"/g).length, 1);
});

test('the finished-task row is the one bot-facing row that is drawn, and its short finish line is not drawn under its card', () => {
  const finishLine = { id: `helper-finished-${id}`, role: 'event', system: 'finished', helperCompletionId: id, text: 'Agent · turn ended; result unverified.' };
  const otherFinish = { id: 'helper-finished-other', role: 'event', system: 'finished', helperCompletionId: 'b'.repeat(64), text: 'Agent · turn ended; result unverified.' };
  const notice = { id: 'n1', role: 'event', text: 'The Codex terminal agent for "x" ended turn t9.' };
  assert.equal(isTaskCardRow(row), true);
  assert.equal(isTaskCardRow(notice), false, 'the same words without the stored task id stay a bot-only notice');
  assert.deepEqual(foldHousekeeping([row, finishLine, otherFinish, notice]).map((m) => m.id), ['m1', 'helper-finished-other']);
  const drawn = internalMessageHtml(row, { esc: String, ui: en, taskUi: he, taskFacts: { finishedAt: at(10, 19), check: { text: 'בדקתי.', at: at(10, 21) } } });
  assert.match(drawn, /class="tc" data-state="checked" dir="rtl"/, 'the card follows the language of the chat and carries the stored check');
});

test('the card is outlined with no fill, and the chat column is 1000px wide', () => {
  assert.match(taskCardCss, /\.tc\{[^}]*border:1px solid var\(--q-line\)/);
  assert.doesNotMatch(taskCardCss, /\.tc\{[^}]*background/);
  assert.match(chatColumnCss, /body\.bot-view #main>\.bot-feed\{max-width:1000px\}/);
  assert.match(chatColumnCss, /body\.bot-view \.composer\.bot-composer\{max-width:1000px\}/);
});
