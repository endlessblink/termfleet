// Search only explicit source alternatives, never runtime/private state.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const [diskRoot, baselineRoot, expected] = process.argv.slice(2);
assert.match(expected || '', /^[a-f0-9]{64}$/);
const graph = JSON.parse(fs.readFileSync('/tmp/termfleet-e2e-source-before.json', 'utf8'));
const files = graph.files.map(({ name }) => ({ name,
  disk: fs.readFileSync(path.join(diskRoot, 'termcontrol/bridge', name), 'utf8'),
  baseline: fs.readFileSync(path.join(baselineRoot, 'termcontrol/bridge', name), 'utf8') }));
const changes = files.filter(file => file.disk !== file.baseline);
assert.ok(changes.length <= 16, 'bounded source alternatives only');
const matches = [];
for (let mask = 0; mask < 2 ** changes.length; mask++) {
  const selected = new Set(changes.filter((_, i) => mask & (1 << i)).map(file => file.name));
  const hash = crypto.createHash('sha256').update(files.map(file => selected.has(file.name) ? file.disk : file.baseline).join('\n')).digest('hex');
  if (hash === expected) matches.push([...selected]);
}
console.log(JSON.stringify({ expected, changed_files: changes.map(file => file.name), matches }, null, 2));
