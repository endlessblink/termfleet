import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fleetCheckerCandidates } from '../../scripts/lib/bot-workflow-preflight.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('AUDIT.6: visual mobile tests fall back gracefully when .captures is read-only under bwrap', () => {
  const exp = fs.readFileSync(path.join(root, 'termcontrol/test/experience-mobile.test.mjs'), 'utf8');
  const nat = fs.readFileSync(path.join(root, 'termcontrol/test/native-choice-http.test.mjs'), 'utf8');
  assert.match(exp, /TC_VISUAL_DIR/);
  assert.match(exp, /os\.tmpdir\(\)/);
  assert.match(nat, /TC_VISUAL_DIR/);
  const pc = fs.readFileSync(path.join(root, 'scripts/private-check.mjs'), 'utf8');
  assert.match(pc, /Promise\.all\(PRIVATE_MOVE_BOTS\.map/);
});

test('AUDIT.7: fleetCheckerCandidates includes cwd-relative paths and termfleet-team marks start-timeout ended', () => {
  const cands = fleetCheckerCandidates({});
  assert.ok(cands.length >= 4, 'expected repo + cwd-relative + config/default candidates');
  const team = fs.readFileSync(path.join(root, 'scripts/termfleet-team.mjs'), 'utf8');
  assert.match(team, /endReason:\s*'start-timeout'/);
});
