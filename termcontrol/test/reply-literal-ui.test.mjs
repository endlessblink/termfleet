import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as contract from '../bridge/reply-contract.mjs';
import { plainOldUpdate } from '../app/task-card.mjs';
import { reportRows, reportHtml } from '../app/report-rows.mjs';
import { chromium } from 'playwright';

const html = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const start = html.indexOf('const esc = ');
const end = html.indexOf("return `<div class=\"rich\">${out.join('')}</div>`;\n}", start);
const renderer = html.slice(start, end) + "return `<div class=\"rich\">${out.join('')}</div>`;\n}";
const messageStart = html.indexOf('function messageHtml(');
const messageEnd = html.indexOf('\n}', messageStart) + 2;
const botLine = html.split('\n').find(line => line.includes("if(m.role==='bot')return"));
const { richText, renderBot } = new Function('replyParts', 'mapReplyProse', 'plainOldUpdate', 'reportRows', 'reportHtml', `${renderer}\n${html.slice(messageStart, messageEnd)}
  const ui = en => en, icon = () => '', goAheadAsk = () => false, replyDetailsHtml = () => '';
  const bot = {name:'Assistant'}, when = '', data = {messages:[]};
  return { richText, renderBot: m => { ${botLine} } };
`)(contract.replyParts, contract.mapReplyProse, plainOldUpdate, reportRows, reportHtml);

test('browser literals respect tilde and backtick fence type and length and retain pasted tags', () => {
  for (const [open, inner, close] of [['~~~~text', '```\n~~~', '~~~~'], ['````text', '```\n~~~', '````'], ['~~~text', '```', '']]) {
    const payload = `<pasted_content data-x="1">\nGoal: literal\n${inner}\nTask: literal too\n</pasted_content>\n`;
    const out = richText(`${open}\n${payload}${close}`);
    assert.match(out, /<pre><code>/);
    assert.ok(out.includes('&lt;pasted_content data-x=&quot;1&quot;&gt;'));
    assert.ok(out.includes('Goal: literal'));
    assert.ok(out.includes(inner));
    assert.ok(out.includes('&lt;/pasted_content&gt;'));
  }
});
test('legacy display normalization keeps original bot copy and source text byte-for-byte', () => {
  const source = 'Update: the agent working on "Task" has finished.\nOriginal report: quoted, not yet checked\n~~~~text\n<pasted_content>\r\nGoal: payload\r\n</pasted_content>\n~~~~';
  const out = renderBot({ role: 'bot', id: 'message', text: source });
  const escape = value => value.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  assert.ok(out.includes(`data-copy-text="${escape(source).replace(/\r/g,'&#13;')}"`));
  assert.ok(out.includes(`<pre dir="auto">${escape(source)}</pre>`));
  assert.ok(out.includes('I have not checked the result yet;'));
  assert.ok(out.includes('<pre><code>&lt;pasted_content&gt;'));
});
test('browser parsing retains original CRLF in visible code and the copy source', async () => {
  const source = 'Original reply\r\n~~~~text\r\n<pasted_content>\r\nGoal: literal\r\n</pasted_content>\r\n~~~~';
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(renderBot({ role: 'bot', id: 'message', text: source }));
    assert.equal(await page.locator('[data-copy-text]').getAttribute('data-copy-text'), source);
    assert.equal(await page.locator('.bubble pre code').textContent(), contract.replyParts(source).find(part => part.code).content);
  } finally { await browser.close(); }
});
