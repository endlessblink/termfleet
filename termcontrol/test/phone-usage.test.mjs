import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
test('phone usage route records controls only, bounded, behind the same sign-in as the other routes', () => {
  const at = server.indexOf("'/api/usage'");
  assert.ok(at > 0, 'route exists');
  const block = server.slice(at, at + 1200);
  assert.match(block, /raw\.length>512/, 'body is capped');
  assert.match(block, /phone-usage\.jsonl/);
  assert.doesNotMatch(block, /body\??\.text|message/i, 'no message text is stored');
  assert.ok(at > server.indexOf('currentUser'), 'defined after the sign-in helper');
});
test('phone page sends control names, not text', () => {
  const at = page.indexOf("fetch('/api/usage'");
  assert.ok(at > 0);
  const around = page.slice(at - 500, at + 300);
  assert.doesNotMatch(around, /innerText|textContent|\.value/);
});

test('the beacon sits in a script the browser actually runs (not inside a script with a src)', () => {
  const at = page.indexOf('Usage trace (S2.37)');
  const open = page.lastIndexOf('<script', at);
  assert.ok(open > 0 && at > open);
  const tag = page.slice(open, page.indexOf('>', open) + 1);
  assert.doesNotMatch(tag, /\ssrc=/, 'a script with src ignores its inline body: ' + tag);
});
