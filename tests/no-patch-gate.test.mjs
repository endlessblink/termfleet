import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { patchTalk, setCause, causeDecision } from '../scripts/lib/no-patch.mjs';
import { decideStop, decidePre } from '../scripts/termfleet-no-patch-gate.mjs';

const active = { id: 'S2.14', at: Date.now() };
test('describing the work as a patch, stopgap or workaround is caught', () => {
  for (const t of ['This is a patch.', 'a safety net for now', 'It is only a stopgap until Slice 3.', 'quick fix', 'A workaround that relays it.']) assert.ok(patchTalk(t), t);
});
test('plain statements, and saying it is NOT a patch, pass', () => {
  for (const t of ['The handover is now a helper, not a gate.', 'This is not a patch.', 'No patches: the rule changed.', 'instead of a workaround we changed the gate', 'The no-patch gate refuses it.', 'a no-patch rule']) assert.equal(patchTalk(t), null, t);
});
test('the stop check refuses patch talk in a plan session only', () => {
  assert.equal(decideStop({ text: 'This is a safety net.', active }).ok, false);
  assert.equal(decideStop({ text: 'This is a safety net.', active: null }).ok, true);
  assert.equal(decideStop({ text: 'The rule changed and the check passes.', active }).ok, true);
});
test('a code change needs a recorded root cause for the active task', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cause-')), 'c.json');
  assert.equal(causeDecision({ activeTask: 'S2.14', file }).allow, false);
  assert.equal(setCause({ task: 'S2.14', rule: 'short', change: 'short' }, { file }).ok, false);
  assert.equal(setCause({ task: 'S2.14', rule: 'The handover was a gate that could refuse for fifteen reasons.', change: 'This is a quick fix for the handover refusal case.' }, { file }).ok, false);
  assert.equal(setCause({ task: 'S2.14', rule: 'The handover was a gate that could refuse for fifteen reasons.', change: 'The handover becomes a helper that never blocks the message.' }, { file }).ok, true);
  assert.equal(causeDecision({ activeTask: 'S2.14', file }).allow, true);
  assert.equal(causeDecision({ activeTask: 'S2.99', file }).allow, false);
  assert.equal(causeDecision({ activeTask: 'S2.14', file, now: Date.now() + 3 * 3600_000 }).allow, false);
});
test('the edit hook blocks repo code without a cause and ignores docs and other repos', () => {
  const repo = '/media/endlessblink/data/my-projects/ai-development/devops/termfleet';
  const cause = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cause-')), 'none.json');
  process.env.TERMFLEET_CAUSE_FILE = cause; // read at import time elsewhere; the decision below passes the file through defaults
  const code = { tool_name: 'Edit', tool_input: { file_path: `${repo}/termcontrol/bridge/bots.mjs` } };
  const r = decidePre(code, { active: { id: 'S9.9', at: Date.now() }, repo });
  assert.equal(r.allow, false);
  assert.equal(decidePre({ tool_name: 'Edit', tool_input: { file_path: `${repo}/notes.md` } }, { active, repo }).allow, true);
  assert.equal(decidePre({ tool_name: 'Edit', tool_input: { file_path: '/elsewhere/x.mjs' } }, { active, repo }).allow, true);
});
