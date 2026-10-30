// Live check 2026-10-31 00:38: pc-helper could not move from Claude to Codex (an embedded picture, an
// unfamiliar block, then size) and paused. A long or unusual history must still move, honestly.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { captureContext } from '../bridge/provider-context.mjs';

test('embedded pictures, unfamiliar blocks and long history still move, saying what was left out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-move-'));
  process.env.TC_UPLOAD_DIR ||= dir;
  const transcript = path.join(dir, 't.jsonl');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const rows = [{ type: 'user', message: { content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') } }, { type: 'text', text: 'look at this' }] } },
    { type: 'assistant', message: { content: [{ type: 'tool_reference', name: 'x' }, { type: 'text', text: 'ok' }] } }];
  for (let i = 0; i < 400; i++) rows.push({ type: 'user', message: { content: `message ${i} ${'words '.repeat(60)}` } });
  fs.writeFileSync(transcript, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const bot = { id: 'move00000001', name: 'Mover', cwd: dir, provider: 'claude', active: 'claude', sessions: {} };
  const chat = Array.from({ length: 300 }, (_, i) => ({ id: String(i), at: i, role: i % 2 ? 'bot' : 'operator', text: `chat ${i} ${'x'.repeat(200)}` }));
  const c = captureContext(bot, chat, { resolveTranscript: () => transcript });
  assert.ok(Buffer.byteLength(c.json) <= 65536);
  assert.match(c.payload.coverage, /^Newest history only: the oldest \d+ chat messages/);
  assert.equal(c.payload.chat.at(-1).text.startsWith('chat 299'), true, 'the newest message travels');
  assert.ok(c.payload.attachments.some((a) => /embedded-[0-9a-f]+\.png$/.test(a.path) && !a.unavailable), 'the embedded picture travels as a file');
  fs.rmSync(dir, { recursive: true, force: true });
});
