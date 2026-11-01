import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
test('the model pill is a quiet pill with room around it, and the message box has an inner margin', () => {
  const rule = /\.bot-composer \.bot-model-pill\{([^}]*)\}/.exec(html)[1];
  assert.match(rule, /background:transparent/); assert.match(rule, /border:1px solid var\(--line\)/); assert.match(rule, /color:var\(--muted\)/);
  assert.match(rule, /margin:2px 4px 2px 2px/); assert.doesNotMatch(rule, /surface-2/);
  assert.match(html, /\.bot-composer\{padding:12px 14px 10px\}/);
});

test('the pill rules are in the always-loaded stylesheet, not inside the script string that only runs when the model sheet opens', () => {
  const line = html.split('\n').find((l) => l.includes('.mp-wrap{position:fixed'));
  assert.ok(line, 'the model sheet style string exists');
  assert.doesNotMatch(line, /bot-model-pill/);
  const before = html.slice(0, html.indexOf('<script'));
  assert.match(before, /\.bot-composer \.bot-model-pill\{/);
});
