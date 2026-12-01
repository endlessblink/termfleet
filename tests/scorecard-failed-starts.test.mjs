import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('a launch refusal is counted even after an acknowledgment, without scoring successful handoffs', (t) => {
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-failed-start-'));
  t.after(() => fs.rmSync(cfg, { recursive: true, force: true }));
  const dir = path.join(cfg, 'bots', 'synthetic'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'bot.json'), JSON.stringify({ id: 'synthetic', name: 'Synthetic' }));
  const rows = [
    { role: 'operator', text: 'Perform the task.' },
    { role: 'bot', text: 'I will check it.' },
    { role: 'handoff', text: 'NOT started: unsupported command: unknown field effort' },
    { role: 'handoff', text: 'Perform another task.' },
    { role: 'bot', text: 'NOT started: this quoted explanation is not a handoff event.' },
  ].map((row, n) => ({ id: String(n), at: 1796162100000 + n * 1000, ...row }));
  fs.writeFileSync(path.join(dir, 'chat.jsonl'), rows.map(JSON.stringify).join('\n') + '\n');
  const args = ['scripts/real-use-scorecard.py', '--since', '2026-12-01T00:00', '--until', '2026-12-02T00:00', '--config', cfg, '--events-db', path.join(cfg, 'none.db')];
  const result = spawnSync('python3', [...args, '--json'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout)[0].failed_starts, 1);
  const summary = spawnSync('python3', args, { encoding: 'utf8' });
  assert.equal(summary.status, 0, summary.stderr);
  assert.match(summary.stdout, /Things Noam would have hit: 1 /);
  assert.match(summary.stdout, /failed starts 1/);

  // The owner's request may be before this window; its refused launch must still be counted.
  const delayed = path.join(cfg, 'bots', 'delayed'); fs.mkdirSync(delayed);
  fs.writeFileSync(path.join(delayed, 'bot.json'), JSON.stringify({ id: 'delayed', name: 'Delayed' }));
  fs.writeFileSync(path.join(delayed, 'chat.jsonl'), JSON.stringify({ id: 'late', at: rows[2].at, role: 'handoff', text: '  not started: timeout' }) + '\n');
  const later = spawnSync('python3', [...args, '--json'], { encoding: 'utf8' });
  assert.equal(later.status, 0, later.stderr);
  const failureOnly = JSON.parse(later.stdout).find(row => row.bot === 'Delayed');
  assert.equal(failureOnly.failed_starts, 1);
  assert.equal(failureOnly.owner, 0);
});
