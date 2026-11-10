// S2.66 (manager rule 9: prove it in his real chats): the scorecard shows the longest wait for a first visible sign after a
// message of his, and how many questions to him are still open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

test('the scorecard reports the longest wait for a first sign and the open questions to him', (t) => {
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-scorecard-'));
  t.after(() => fs.rmSync(cfg, { recursive: true, force: true }));
  const dir = path.join(cfg, 'bots', 'b1'); fs.mkdirSync(dir, { recursive: true });
  const t0 = Date.now() - 3_600_000;
  fs.writeFileSync(path.join(dir, 'bot.json'), JSON.stringify({ id: 'b1', name: 'Wait bot' }));
  fs.writeFileSync(path.join(dir, 'chat.jsonl'), [
    { id: 'o1', role: 'operator', text: 'first', at: t0 },
    { id: 'a1', role: 'activity', text: 'Checking something', at: t0 + 5_000 },          // not a sign he can read
    { id: 'a2', role: 'activity', progress: true, text: 'Reading the scan result.', at: t0 + 25_000 },
    { id: 'b1', role: 'bot', text: 'Done.', at: t0 + 60_000, question: { text: 'Is that enough?', options: ['Yes', 'No'] } },
    { id: 'o2', role: 'operator', text: 'second', at: t0 + 120_000 },
    { id: 'b2', role: 'bot', text: 'On it.', at: t0 + 128_000 },
    { id: 'b3', role: 'bot', text: 'One more.', at: t0 + 130_000, question: { text: 'Which one?', options: ['A', 'B'] } },
    { id: 'o3', role: 'operator', text: 'A', answerTo: 'b3', at: t0 + 140_000 },
    { id: 'b4', role: 'bot', text: 'Using A.', at: t0 + 150_000 },
  ].map((r) => JSON.stringify(r)).join('\n') + '\n');
  const since = new Date(t0 - 60_000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  const run = spawnSync('python3', ['scripts/real-use-scorecard.py', '--since', since, '--config', cfg, '--events-db', path.join(cfg, 'none.db')], { cwd: repo, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /Longest wait for a first sign: 25 s \(Wait bot\)/);
  assert.match(run.stdout, /Open questions to him: 1 \(oldest \d+ min\)/);
  assert.match(run.stdout.trim().split('\n').pop(), /^Things Noam would have hit:/, 'the summary stays the last line');
});
