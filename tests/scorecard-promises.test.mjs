// E-25 condition 4: a next step a bot stated and did not keep is something Noam would have hit. A commitment the bridge had to
// withdraw (not closed after its wakes), or one still open after its wakes, counts as "promises" in the scorecard and in its total.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const since = (t0) => new Date(t0 - 60_000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

test('a stated next step that was not kept is counted as something he would have hit', (t) => {
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-scorecard-promises-')); t.after(() => fs.rmSync(cfg, { recursive: true, force: true }));
  const dir = path.join(cfg, 'bots', 'c1'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'bot.json'), JSON.stringify({ id: 'c1', name: 'Coach' }));
  const t0 = Date.now() - 3_600_000;
  const rows = [
    { id: 'o1', role: 'operator', origin: 'routine', routine: { id: 'r1' }, text: 'Count.', at: t0 },
    { id: 'b1', role: 'bot', text: 'לא בוצע: הקובץ חסר.\nהבא: לאתר אותו.', at: t0 + 1000 },
    { id: 'c1', role: 'commitment', state: 'withdrawn', by: 'bridge', reason: 'not closed after 2 wakes', wakes: 2, scope: { kind: 'routine', routine: 'r1' }, words: 'לאתר אותו', at: t0 + 1100 },
    { id: 'c2', role: 'commitment', state: 'open', wakes: 2, scope: { kind: 'routine', routine: 'r1' }, words: 'לספור שוב', at: t0 + 1200 },
    { id: 'c3', role: 'commitment', state: 'done', evidence: 'נמצא', wakes: 1, scope: { kind: 'routine', routine: 'r1' }, words: 'x', at: t0 + 1300 },
    { id: 'c4', role: 'commitment', state: 'withdrawn', by: 'bot', reason: 'כבר לא נחוץ', wakes: 1, scope: { kind: 'routine', routine: 'r1' }, words: 'y', at: t0 + 1400 },
  ];
  fs.writeFileSync(path.join(dir, 'chat.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const out = spawnSync('python3', ['scripts/real-use-scorecard.py', '--since', since(t0), '--config', cfg, '--events-db', path.join(cfg, 'none.db'), '--json'], { cwd: repo, encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  const [coach] = JSON.parse(out.stdout);
  assert.equal(coach.promises, 2, 'withdrawn by the bridge, and open after its wakes; kept or dropped by the bot are not');
  const text = spawnSync('python3', ['scripts/real-use-scorecard.py', '--since', since(t0), '--config', cfg, '--events-db', path.join(cfg, 'none.db')], { cwd: repo, encoding: 'utf8' });
  assert.match(text.stdout, /Things Noam would have hit: 2 \(.*promises not kept 2/);
});
