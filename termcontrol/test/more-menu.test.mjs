import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const js = fs.readFileSync(new URL('../app/mobile-session-controls.mjs', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../app/terminal-chat.css', import.meta.url), 'utf8');

test('the chat header shows a quiet "..." menu, not the sliders button (J)', () => {
  assert.doesNotMatch(js, /M4 6h5m4 0h7/, 'sliders icon is gone');
  assert.match(js, /circle cx="5" cy="12"[^>]*\/><circle cx="12" cy="12"[^>]*\/><circle cx="19" cy="12"/);
  assert.match(js, /ui\('More','עוד'\)/);
  const rule = css.match(/header:has\(\.terminal-header-meta\) \.mobile-session-controls\{[^}]*\}/)[0];
  assert.match(rule, /border:0/);
  assert.match(rule, /background:none/);
});

test('the menu keeps every setting the sliders button held', () => {
  for (const label of ['חיפוש בשיחה', 'הרצת פקודה', 'עצירת הפעולה הנוכחית', 'פרטי הסשן', 'סגירת מסוף…']) assert.ok(js.includes(label), label);
});
