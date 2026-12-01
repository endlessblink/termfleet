import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const html = fs.readFileSync(path.join(process.cwd(), 'termcontrol/app/index.html'), 'utf8');

test('bot chat .msg-time is visible below messages and uses clockText(m.at)', () => {
  assert.doesNotMatch(html, /#main \.bot-feed \.msg>\.msg-time\{display:none\}/);
  assert.match(html, /#main \.bot-feed \.msg>\.msg-time\{[^}]*position:static[^}]*display:block/);
  assert.match(html, /const when=m\.at\?\(clockText\(m\.at\)\|\|ago\(m\.at\)\):'';/);
});
