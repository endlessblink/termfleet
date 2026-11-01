import test from 'node:test';
import assert from 'node:assert/strict';
import { requestsHtml, agentsHtml } from '../app/work-panel.mjs';

const tone = (s) => ({ 'נדרש מענה': 'waiting', 'בטיפול': 'working', 'מוכן לבדיקה': 'ready' })[s] || 'new';
const row = (title, status, category = 'יומן הבריאות', bucket = 'open') => ({ title, status, category, bucket });

test('agents are cards with their last update and a way to open the terminal; nothing running says so', () => {
  const html = agentsHtml([{ id: 'terminal-1', name: 'Kettlebell request fix', title: 't', update: 'עובד על הבדיקות', status: 'בטיפול' }], tone);
  assert.match(html, /wp-agent wp-work/); assert.match(html, /href="#terminal-1"/); assert.match(html, /עובד על הבדיקות/);
  assert.match(agentsHtml([], tone), /אין סוכנים/);
});
test('text from data is escaped, never injected', () => {
  assert.doesNotMatch(requestsHtml([row('<img src=x onerror=alert(1)>', 'בטיפול')], tone), /<img/);
});

