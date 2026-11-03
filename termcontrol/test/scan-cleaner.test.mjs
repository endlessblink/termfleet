import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { findScans } from '../../scripts/scan-cleaner.mjs';

const ps = `  PID ELAPSED   RSS COMMAND COMMAND
 101 5000 9000 gdu gdu /home/endlessblink
 102 4000 2000 find find / -name x
 103 90 2000 du du -sh /home
 104 6000 3000 rg rg foo src/
 105 6000 3000 rg rg foo /home/endlessblink
 106 6000 3000 node node server.mjs
`;
test('old wide scans are listed; short ones, project searches and other programs are not', () => {
  const pids = findScans(ps, { minMinutes: 10 }).map((s) => s.pid).sort();
  assert.deepEqual(pids, [101, 102, 105]);
});
test('stopping without --yes is refused and touches nothing', () => {
  const r = spawnSync(process.execPath, [new URL('../../scripts/scan-cleaner.mjs', import.meta.url).pathname, '--stop', '1'], { encoding: 'utf8' });
  assert.equal(r.status, 2); assert.match(r.stderr, /needs --yes/);
});
test('a pid that is not a running scan is left alone even with --yes', () => {
  const r = spawnSync(process.execPath, [new URL('../../scripts/scan-cleaner.mjs', import.meta.url).pathname, '--stop', String(process.pid), '--yes'], { encoding: 'utf8' });
  assert.match(r.stdout, /left alone/);
});
