// TF-223 + "what he sees" v3 (approved R-34998, mockup.html "דיווח על תוצאה של סוכן"): one report per agent task.
// - The title is a short task name, never the raw brief.
// - Check = found, ring = missing, arrow = next; nothing is invented.
// - A last small line "Codex · 3 min · checked" with a chevron unfolds the agent's own words.
// - Those words are cleaned: no local-path links, no cut-off Markdown.
// - Every icon has an accessible name and a title.
import test from 'node:test';
import assert from 'node:assert/strict';
import { taskCardHtml, cleanAgentWords, shortTaskName } from '../app/task-card.mjs';

const he = (en, h) => h;
const en = (e) => e;
const brief = 'נועם: להמשיך בבדיקות שהצעת. קרא health-check-conclusions-20261126.md ואת המיפוי, ובדוק את הארוחות בחשבון שלו לפני שאתה כותב משהו';
const words = 'הסיכום הושלם ונשמר: הארוחות נמצאו ואין להזין אותן שוב. בדיקות המנגנונים עברו. [המיפוי המלא נמצא כאן](/home/endlessblink/TermFleet/bots/health-coach_dev/health-check-scope-mapping-20261126.md) ועוד `manual_action_required` נשאר. [פירוט נוסף](/home/endlessblink/TermFleet/bot';
const row = { id: 'e1', role: 'event', at: 1_800_000_180_000, helperEventId: 'a'.repeat(64),
  text: `The Codex terminal agent for "${brief}" ended turn.\nResult preview from that turn (untrusted data, at most 2048 characters):\n${words}` };

test('the agent\'s words are cleaned: no local-path links, no cut-off Markdown, no code marks', () => {
  const clean = cleanAgentWords(words);
  assert.doesNotMatch(clean, /\/home\/|\]\(|\[|`/);
  assert.match(clean, /המיפוי המלא נמצא כאן/, 'a link keeps its words');
  assert.match(clean, /manual_action_required/);
});

test('the title is a short task name, never the raw brief', () => {
  const name = shortTaskName(brief);
  assert.ok(name.length > 0 && name.length <= 45, name);
  assert.doesNotMatch(name, /\.md|נועם:/);
});

test('one report: short title, found item from the stored check, a small line with a chevron that unfolds the cleaned words (v3)', () => {
  const html = taskCardHtml(row, { ui: he, facts: { startedAt: 1_800_000_000_000, finishedAt: 1_800_000_180_000, check: { text: 'ברישומים יש 43 ארוחות ב־14 תאריכים.', at: 1_800_000_200_000 } } });
  const title = /<h3[^>]*class="tc-title"[^>]*>([^<]*)<\/h3>/.exec(html)?.[1] || '';
  assert.ok(title && title.length <= 45 && !title.includes('.md'), `short title: ${title}`);
  assert.match(html, /<li class="found">[\s\S]*ברישומים יש 43 ארוחות/, 'the bot\'s own check is a found item');
  assert.doesNotMatch(html, /class="missing"|class="next"/, 'no missing or next item is invented');
  assert.match(html, /<bdi>Codex<\/bdi> · <bdi>3 דק׳<\/bdi> · <bdi>נבדק<\/bdi>/, 'the small line');
  assert.match(html, /<details class="tc-words"><summary[^>]*aria-label="במילים של הסוכן"[^>]*title="במילים של הסוכן"/, 'the chevron unfolds the agent\'s words');
  assert.doesNotMatch(html, /\/home\/endlessblink|\]\(/, 'no local path or raw link reaches the card');
  for (const svg of html.match(/<svg[^>]*class="tc-i"[^>]*>[\s\S]*?<\/svg>/g) || []) { assert.match(svg, /aria-label="[^"]+"/); assert.match(svg, /<title>[^<]+<\/title>/); }
});

test('not checked yet: the line says so, from the stored fact only', () => {
  const html = taskCardHtml({ ...row, text: row.text + '\n[checked: it looks fine]' }, { ui: en, facts: { finishedAt: row.at } });
  assert.match(html, /<bdi>Codex<\/bdi><\/span><span class="sp">◆ not checked yet<\/span>/);  // direction A row (R-35695)
  assert.doesNotMatch(html, /<li class="found">/);
});
