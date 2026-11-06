// S2.34/S2.25 fix proof: the generated plan carries task order. A DEPENDS ON note must reach the Deps column and a LANE note must
// become a Delivery Lines block (the Lanes screen of Watchpost reads it). On the version before this change the Deps cell was always "-"
// and no block existed, so these assertions fail there and pass now. Uses only temporary databases (the real one is refused in tests).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../bridge/task-store.mjs';
import { importTasksMd, appendTaskNote } from '../bridge/task-door.mjs';
import { renderMasterPlan } from '../../scripts/lib/plan-generate.mjs';

const db = () => openStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tf-order-')), 'plan.db'));
const SOURCE = '# Tasks\n\n## Slice 2 — all bots\n- [ ] S2.35 Delivery base\n- [ ] S2.25 Event log\n- [ ] S2.39 Keep connected\n';

test('a DEPENDS ON note reaches the Deps column and the lane becomes a Delivery Lines block in order', () => {
  const d = db();
  importTasksMd(d, SOURCE);
  appendTaskNote(d, 'S2.25', 'DEPENDS ON S2.35');
  appendTaskNote(d, 'S2.39', 'DEPENDS ON S2.25');
  for (const id of ['S2.35', 'S2.25', 'S2.39']) appendTaskNote(d, id, 'LANE Reliability path');
  const md = renderMasterPlan(d, { carried: [], now: '2026-11-06' });
  const row = (id) => md.split('\n').find((line) => line.startsWith(`| ${id} |`)) || '';
  assert.match(row('S2-25'), /\| S2-35 \|/, 'the dependency of S2.25 must appear in its Deps cell');
  assert.match(row('S2-39'), /\| S2-25 \|/);
  assert.match(row('S2-35'), /\| Reliability path \|/, 'the LANE note must set the lane column');
  assert.match(md, /### Delivery Lines/);
  assert.match(md, /Sequence: S2-35, S2-25, S2-39/, 'the lane is listed in dependency order');
});

test('the last note wins so a wrong dependency can be corrected', () => {
  const d = db();
  importTasksMd(d, SOURCE);
  appendTaskNote(d, 'S2.25', 'DEPENDS ON S2.35');
  appendTaskNote(d, 'S2.25', 'DEPENDS ON -');
  const md = renderMasterPlan(d, { carried: [], now: '2026-11-06' });
  const line = md.split('\n').find((l) => l.startsWith('| S2-25 |')) || '';
  assert.doesNotMatch(line, /\| S2-35 \|/);
});
