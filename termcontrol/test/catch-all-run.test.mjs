import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// S2.81 (Noam R-25607, 9 Nov): one command runs the whole Catch-all lane and prints a plain pass or fail list that names
// the first failing step. The steps are the lane's own checks; none of them is skipped silently.
const load = async () => { const mod = await import('../../scripts/catch-all-run.mjs').catch(() => null); assert.ok(mod, 'the run-everything script exists'); return mod; };

test('the plan of steps covers the matrix, replays, cross-surface scenarios and every audit', async () => {
  const { STEPS } = await load();
  const names = STEPS.map((s) => s.name);
  for (const want of ['replay gate', 'cross-surface scenarios', 'unasked-terminal audit', 'status audit', 'real-chat scorecard', 'coverage matrix']) assert.ok(names.includes(want), `missing step: ${want}`);
});

test('the report is one plain list and names the first failing step', async () => {
  const { report } = await load();
  const out = report([{ name: 'a', ok: true }, { name: 'b', ok: false, detail: 'two cells failed' }, { name: 'c', ok: false }]);
  assert.match(out.text, /PASS .*a/);
  assert.match(out.text, /FAIL .*b/);
  assert.equal(out.firstFailing, 'b');
  assert.equal(out.ok, false);
  assert.equal(report([{ name: 'a', ok: true }]).ok, true);
});

test('the command is documented where Noam can find it', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts?.['lane:catch-all'], 'npm run lane:catch-all exists');
});
