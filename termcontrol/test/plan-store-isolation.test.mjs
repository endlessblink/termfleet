// A test run must never WRITE the real plan database (6 Nov: a full-suite run imported a fixture into it three times and wiped the live plan).
// Reading it stays allowed (two private checks read it on purpose). To keep this test itself harmless it points HOME at a temp folder, so the
// protected database is a throwaway file (TF_PLAN_DB_PROTECTED), and loads fresh copies of the modules that read it at load time.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('writes to the real plan database are refused inside a test run, reads and temporary databases are not', async () => {
  assert.ok(process.env.NODE_TEST_CONTEXT, 'this file runs under node --test');
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-iso-home-'));
  const realFile = path.join(fakeHome, '.local/share/termfleet/plan-tasks.db');
  const oldProtected = process.env.TF_PLAN_DB_PROTECTED;
  process.env.TF_PLAN_DB_PROTECTED = realFile;
  try {
    const nonce = `?iso=${Date.now()}`;
    const store = await import(new URL(`../bridge/task-store.mjs${nonce}`, import.meta.url));
    const door = await import(new URL(`../bridge/task-door.mjs${nonce}`, import.meta.url));
    const real = store.openStore(realFile);                       // opening (reading) is allowed
    assert.ok(real.prepare('SELECT 1 AS ok').get().ok);
    assert.throws(() => door.importTasksMd(real, '# Tasks\n## Slice 2\n- [ ] S2.40 fixture\n'), /refusing to write the real plan database/);
    assert.throws(() => door.initializePlanAuthority(real, {}), /refusing to write the real plan database/);
    const temp = store.openStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tf-iso-')), 'ok.db'));
    door.importTasksMd(temp, '# Tasks\n## Slice 2\n- [ ] S2.40 fixture\n');
    assert.equal(temp.prepare("SELECT count(*) AS n FROM plan_lines WHERE kind='task'").get().n, 1);
    real.close(); temp.close();
  } finally {
    if (oldProtected === undefined) delete process.env.TF_PLAN_DB_PROTECTED; else process.env.TF_PLAN_DB_PROTECTED = oldProtected;
  }
});
