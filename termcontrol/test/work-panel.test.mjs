import test from 'node:test';
import assert from 'node:assert/strict';
import { requestsHtml, agentsHtml } from '../app/work-panel.mjs';

const tone = (s) => ({ 'נדרש מענה': 'waiting', 'בטיפול': 'working', 'מוכן לבדיקה': 'ready' })[s] || 'new';
const row = (title, status, category = 'יומן הבריאות', bucket = 'open') => ({ title, status, category, bucket });

test('what needs Noam is a lane on top; the other open requests are one folded line, each with a state class', () => {
  const html = requestsHtml([row('להפעיל את התיקון', 'נדרש מענה', 'אימון', 'owner'), row('קטלבל בלבד', 'בטיפול', 'אימון'), row('גרנולה בתפריט', 'בטיפול', 'תפריט')], tone);
  assert.equal((html.match(/class="wp-lane /g) || []).length, 1);
  assert.ok(html.indexOf('wp-lane need') < html.indexOf('wp-old'), 'needs you comes first, the open requests are folded after it');
  assert.match(html, /wp-req wp-wait/); assert.match(html, /wp-req wp-work/);
  assert.match(html, /נדרש מענה/);
});
test('finished and context items fold into one summary line; an empty list says so plainly', () => {
  const html = requestsHtml([row('בוצע', 'מוכן לבדיקה', 'אימון', 'history')], tone);
  assert.match(html, /wp-lane done/);
  assert.match(requestsHtml([], tone), /אין בקשות פתוחות/);
});
test('agents are cards with their last update and a way to open the terminal; nothing running says so', () => {
  const html = agentsHtml([{ id: 'terminal-1', name: 'Kettlebell request fix', title: 't', update: 'עובד על הבדיקות', status: 'בטיפול' }], tone);
  assert.match(html, /wp-agent wp-work/); assert.match(html, /href="#terminal-1"/); assert.match(html, /עובד על הבדיקות/);
  assert.match(agentsHtml([], tone), /אין סוכנים/);
});
test('text from data is escaped, never injected', () => {
  assert.doesNotMatch(requestsHtml([row('<img src=x onerror=alert(1)>', 'בטיפול')], tone), /<img/);
});

test('needs-you stays visible on top while the other open requests sit in the fold', () => {
  const rows = Array.from({ length: 9 }, (_, i) => row('בקשה ' + i, i === 8 ? 'נדרש מענה' : 'בטיפול', 'אימון'));
  const html = requestsHtml(rows, tone);
  assert.equal((html.match(/class="wp-req /g) || []).length, 9);
  assert.ok(html.indexOf('בקשה 8') < html.indexOf('wp-old'), 'the request that needs Noam is above the fold');
});
