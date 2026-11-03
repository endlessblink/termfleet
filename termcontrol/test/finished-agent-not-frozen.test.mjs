// Noam 2026-11-01 (R-21618/19): "what systemic fix covers this and has it been done already?" The finished-agent check never ran in real use
// because one interrupted routine delivery kept the whole automatic-actions switch paused ("unsettled automatic operations").
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAutomaticActionBarrier } from '../bridge/automation-pause.mjs';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tc-ap-'));
test('an old uncertain delivery no longer pauses the global switch (S2.35) and is not a maintenance pause', () => {
  const ops = tmp();
  const row = { version: 1, id: 'a1', kind: 'delivery', label: 'automatic delivery', reference: { kind: 'routine', source_id: 's', pane_id: 'p' } };
  fs.writeFileSync(path.join(ops, 'a1.pending.json'), JSON.stringify(row));
  const barrier = createAutomaticActionBarrier({ file: path.join(tmp(), 'automatic-actions.paused'), operationsDir: ops, env: {} });
  assert.equal(barrier.paused, false);
  assert.equal(barrier.status().reason, null);
  assert.equal(barrier.status().retained.length, 1, 'it is still recorded, locally');
  assert.equal(barrier.maintenancePaused, false);
});
test('a real maintenance marker or a draining bridge is still a maintenance pause', () => {
  const dir = tmp(); const file = path.join(dir, 'automatic-actions.paused'); fs.writeFileSync(file, '{}');
  assert.equal(createAutomaticActionBarrier({ file, operationsDir: tmp(), env: {} }).maintenancePaused, true);
  assert.equal(createAutomaticActionBarrier({ file: path.join(dir, 'none'), operationsDir: tmp(), env: { TC_PAUSE_AUTOMATIC_ACTIONS: '1' } }).maintenancePaused, true);
});
test('the bot wake uses the maintenance pause, not the global one', () => {
  const src = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.match(src, /bots\.automaticOpen = \(\) => automatic\.maintenancePaused === false/);
});
