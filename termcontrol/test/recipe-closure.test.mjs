import test from 'node:test';
import assert from 'node:assert/strict';

// S2.38: a recipe owns its dependency scope; unrelated files (UI specs, other sessions' work) cannot reset its Done.
test('a recipe depends on the import closure of its own scenario, not on the whole source tree', async () => {
  const mod = await import('../../scripts/lib/plan-progress-recipe.mjs');
  assert.equal(typeof mod.recipeSources, 'function', 'the closure is computed by the recipe module');
  const files = mod.recipeSources(['scripts/lib/automation-pause-scenario.mjs', 'scripts/lib/automation-pause-recipe.mjs']);
  for (const mine of ['termcontrol/bridge/automation-pause.mjs', 'scripts/lib/automation-pause-scenario.mjs', 'termcontrol/bridge/plan-completion.mjs', 'scripts/lib/plan-progress-recipe.mjs', 'package.json'])
    assert.ok(files.includes(mine), `${mine} is part of the closure`);
  assert.ok(!files.some((f) => /^tests\//.test(f)), 'no UI spec is in the closure');
  assert.ok(!files.includes('termcontrol/test/quiet-look.test.mjs'), 'an unrelated test is not in the closure');
  const again = mod.recipeSources(['scripts/lib/automation-pause-recipe.mjs', 'scripts/lib/automation-pause-scenario.mjs']);
  assert.deepEqual(again, files, 'the closure is stable and sorted');
});
