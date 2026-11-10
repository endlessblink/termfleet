// S2.98 proof test (Noam R-26071): the old card split a long question at every full stop into a numbered list.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the card keeps the question apart from its background instead of numbering sentences', () => {
  const src = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  const found = /function splitAsk\(text\)\{[\s\S]*?\n\}/.exec(src);
  assert.ok(found, 'the card has the split rule');
  const splitAsk = new Function(`${found[0]}; return splitAsk;`)();
  assert.deepEqual(splitAsk('The repair is ready. Another release is running. Who should release it?'), { q: 'Who should release it?', why: 'The repair is ready. Another release is running.' });
});
