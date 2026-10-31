import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const run = (rows) => {
  const code = `import importlib.util,json,sys\nspec=importlib.util.spec_from_file_location('s','scripts/real-use-scorecard.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)\nprint(json.dumps(m.share_pct(json.loads(sys.stdin.read()))))`;
  const r = spawnSync('python3', ['-'], { cwd: repo, input: code.replace('sys.stdin.read()', `'${JSON.stringify(rows)}'`), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout);
};
test('each bot gets its percent share of the window total', () => {
  const out = run([{ k_tokens: 750 }, { k_tokens: 250 }]);
  assert.deepEqual(out.map((r) => r.share_pct), [75, 25]);
});
test('an empty window gives zero, never a division error', () => {
  assert.deepEqual(run([{ k_tokens: 0 }]).map((r) => r.share_pct), [0]);
});
