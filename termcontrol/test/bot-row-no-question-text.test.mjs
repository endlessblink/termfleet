// Noam 2026-11-02 (screenshot of health-coach_dev): "I dont want this textual description on the side here". A bot that needs him shows the small red icon only, never the question text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
test('the bot list row never prints the pending question text or an "Open question" hint', () => {
  const row = html.slice(html.indexOf('const row=b=>{'), html.indexOf('const shown=bots.filter'));
  assert.doesNotMatch(row, /bot-help-hint/);
  assert.doesNotMatch(row, /attention\.text/);
  assert.match(row, /rs-redicon/);
});
