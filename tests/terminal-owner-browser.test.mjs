import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

test('canonical admission runs both real terminal browser families in physical isolation', {timeout:420000}, () => {
  const source = fs.realpathSync(fileURLToPath(new URL('..', import.meta.url)));
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('./fixtures/terminal-owner-browser-check.mjs', import.meta.url))], {
    cwd:source, env:process.env, encoding:'utf8', timeout:400000, maxBuffer:20 * 1024 * 1024,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const rows = result.stdout.trim().split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line));
  const evidence = rows.filter(row => row.kind === 'terminal-owner-browser-check');
  assert.equal(evidence.length, 1, result.stdout);
  assert.equal(evidence[0].source, source);
  assert.deepEqual(Object.keys(evidence[0].families).sort(), ['exclusive-owner-child.spec.ts','grid-feed-status.spec.ts']);
  assert.ok(Object.values(evidence[0].families).every(count => Number.isSafeInteger(count) && count > 0));
  assert.equal(evidence[0].passed, Object.values(evidence[0].families).reduce((sum, count) => sum + count, 0));
});
