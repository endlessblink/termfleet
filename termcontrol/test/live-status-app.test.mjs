import test from 'node:test';
import assert from 'node:assert/strict';
import { decideLive } from '../../scripts/lib/live-status.mjs';

const git = (ancestors) => ({ dirty: () => false, lastCommit: () => 'c1', isAncestor: (a, b) => ancestors.some(([x, y]) => x === a && y === b) });
const facts = (appCommit) => ({ live: 'L', bridgeLoaded: true, appCommit });

test('an app-side file is LIVE once the running app window was built from a commit that contains it', () => {
  const r = decideLive({ files: ['src/components/MagicCanvas.tsx'], facts: facts('abc123def456'), git: git([['c1', 'L'], ['c1', 'abc123def456']]) });
  assert.equal(r.rows[0].state, 'LIVE');
});
test('an app-side file still needs a relaunch when the running window is older than its commit, or no window runs', () => {
  assert.equal(decideLive({ files: ['src/a.ts'], facts: facts('old000000000'), git: git([['c1', 'L']]) }).rows[0].state, 'APP-SIDE-NEEDS-RELAUNCH');
  assert.equal(decideLive({ files: ['src/a.ts'], facts: facts(null), git: git([['c1', 'L']]) }).rows[0].state, 'APP-SIDE-NEEDS-RELAUNCH');
});
