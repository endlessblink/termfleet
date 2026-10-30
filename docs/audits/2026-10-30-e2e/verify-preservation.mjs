import fs from 'node:fs';
import assert from 'node:assert/strict';
const [before, after] = process.argv.slice(2).map(file => JSON.parse(fs.readFileSync(file, 'utf8')));
for (const key of ['bots', 'files', 'sessions', 'daemon']) assert.deepEqual(after[key], before[key], `${key} preservation changed; investigate without restoring old state`);
console.log(JSON.stringify({ preserved: true, before: before.observed_at, after: after.observed_at,
  bots: after.bots.length, protected_files: after.files.length, sessions: after.sessions.length, daemon: after.daemon }));
