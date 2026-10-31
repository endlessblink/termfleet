import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planDecision, openTasks, exceptions, setActive, addException } from '../scripts/lib/plan-gate.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-gate-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const planDir = path.join(root, 'plan'), requestsDir = path.join(root, 'requests'), repo = path.join(root, 'repo');
  for (const d of [planDir, requestsDir, repo]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(planDir, 'tasks.md'), '# Tasks\n\n## Slice 1 — one chat\n\n- [x] S1.1 done thing\n- [ ] S1.2 open thing\n- [ ] S1.3 other open thing\n\n## Slice 2+ — later\n\n- [ ] 2.1 not allowed yet\n');
  fs.writeFileSync(path.join(requestsDir, 'R-100 - his words.md'), 'x');
  return { ledger: path.join(root, 'no-ledger.jsonl'), planDir, requestsDir, repo, activeFile: path.join(root, 'active.json'), codeFile: path.join(repo, 'src/app.ts') };
}

test('only open Slice 1 tasks count; finished and later-slice tasks do not', (t) => {
  const { planDir } = fixture(t);
  assert.deepEqual(openTasks(planDir).map((x) => x.id), ['S1.2', 'S1.3']);
});

test('a code change in the repo is blocked until a plan task is named', (t) => {
  const f = fixture(t);
  const blocked = planDecision(f.codeFile, f);
  assert.equal(blocked.allow, false);
  assert.match(blocked.message, /S1\.2/);
  assert.equal(setActive('S1.2', f).ok, true);
  assert.equal(planDecision(f.codeFile, f).allow, true);
});

test('finished tasks, later slices and unknown ids cannot be named', (t) => {
  const f = fixture(t);
  for (const id of ['S1.1', '2.1', 'S9.9', 'D80']) assert.equal(setActive(id, f).ok, false, id);
});

test('a named task expires after 2 hours and when it is finished', (t) => {
  const f = fixture(t);
  setActive('S1.2', { ...f, now: 1000 });
  assert.equal(planDecision(f.codeFile, { ...f, now: 1000 + 2 * 3600_000 + 1 }).allow, false);
  fs.writeFileSync(path.join(f.planDir, 'tasks.md'), fs.readFileSync(path.join(f.planDir, 'tasks.md'), 'utf8').replace('- [ ] S1.2', '- [x] S1.2'));
  assert.equal(planDecision(f.codeFile, { ...f, now: 2000 }).allow, false);
});

test('work outside the repo is not this plan\'s business', (t) => {
  const f = fixture(t);
  assert.equal(planDecision('/tmp/elsewhere/file.js', f).allow, true);
});

test('an exception needs a request Noam really wrote, and then unlocks work', (t) => {
  const f = fixture(t);
  assert.equal(addException('fix it', 'R-999', f).ok, false, 'unknown request');
  assert.equal(addException('fix it', undefined, f).ok, false, 'no request id');
  const added = addException('fix the hourly reminder', 'R-100', f);
  assert.equal(added.ok, true);
  assert.deepEqual(exceptions(f.planDir).map((e) => e.id), [added.id]);
  assert.equal(setActive(added.id, f).ok, true);
  assert.equal(planDecision(f.codeFile, f).allow, true);
});

test('a request still only in the live ledger counts, and a finished slice is a planned stop', (t) => {
  const f = fixture(t);
  const ledger = path.join(path.dirname(f.planDir), 'ledger.jsonl');
  fs.writeFileSync(ledger, '{"id":"R-200","words":"fix it"}\n');
  assert.equal(addException('fix it', 'R-200', { ...f, ledger }).ok, true);
  fs.rmSync(path.join(f.planDir, 'exceptions.md'));
  fs.writeFileSync(path.join(f.planDir, 'tasks.md'), '# Tasks\n\n## Slice 1 - one chat\n\n- [x] S1.1 done\n');
  const stop = planDecision(f.codeFile, f);
  assert.equal(stop.allow, false);
  assert.match(stop.message, /Slice 1 has no open tasks left/);
});
