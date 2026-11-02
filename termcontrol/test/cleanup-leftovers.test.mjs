// S2.30 / S2.33 safety row: the leftover cleanup kills only what is in the bridge's own service group, never itself or its parent.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const script = new URL('../../scripts/cleanup-leftovers.sh', import.meta.url).pathname;
test('it lists the leftovers of the service group but never its own parent, and does nothing when the group is empty or unreadable', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tf-cl-')), 'procs');
  fs.writeFileSync(f, `${process.pid}\n4000001\n4000002\n`);
  const r = spawnSync('bash', [script], { env: { ...process.env, CLEANUP_PROCS_FILE: f, CLEANUP_DRYRUN: '1' }, encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /stopping 2 leftover/); assert.match(r.stdout, /4000001/); assert.match(r.stdout, /4000002/); assert.doesNotMatch(r.stdout, new RegExp(`\\b${process.pid}\\b`));
  fs.writeFileSync(f, `${process.pid}\n`);
  assert.equal(spawnSync('bash', [script], { env: { ...process.env, CLEANUP_PROCS_FILE: f, CLEANUP_DRYRUN: '1' }, encoding: 'utf8' }).stdout, '');
  assert.equal(spawnSync('bash', [script], { env: { ...process.env, CLEANUP_PROCS_FILE: '/nonexistent/procs', CLEANUP_DRYRUN: '1' }, encoding: 'utf8' }).status, 0);
});
