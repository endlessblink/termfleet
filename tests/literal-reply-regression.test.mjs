import test from 'node:test';
import assert from 'node:assert/strict';
import { readableReply } from '../termcontrol/bridge/readable-replies.mjs';

test('a requested copyable prompt retains its complete literal text through reply presentation', () => {
  const prompt = [
    'Keep this exact sequence: 1. inspect 2. preserve 3. verify.',
    'Do not replace this prompt with a reference to an earlier answer. '.repeat(15),
    '[keep: 12] NOTHING_NEW [order-done]',
    'The next line has intentional whitespace:',
    '    keep    these    spaces',
  ].join('\n');
  const reply = `Copy this complete prompt:\n\n\`\`\`text\n${prompt}\n\`\`\``;
  const presented = readableReply(reply).text;
  assert.equal(presented.slice(presented.indexOf('```text')), reply.slice(reply.indexOf('```text')));
});
