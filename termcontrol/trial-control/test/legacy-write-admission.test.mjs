import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Bots } from '../../bridge/bots.mjs';
import { Routines } from '../../bridge/routines.mjs';
import { legacyAdapter } from '../legacy.mjs';

test('trial admission preserves explicit create and generation transitions without admitting stale writes', t => {
  const root = mkdtempSync('/tmp/tc-legacy-write-');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bots = new Bots({ dir: join(root, 'bots'), panesNow: async () => [] });
  legacyAdapter({ bots, routines: new Routines({ file: join(root, 'routines.json') }), blocksOld: () => false });
  const created = bots.create({ name: 'Admission fixture', cwd: root });
  assert.equal(created.ok, true);
  assert.ok(created.bot, 'server-installed trial wrapper must preserve create admission');
  const stale = bots.read(created.bot.id);
  assert.equal(bots.archive(stale.id).ok, true);
  assert.equal(bots.write(stale), false);
  assert.equal(existsSync(bots.folder(stale.id)), false);
  assert.equal(bots.restore(stale.id).ok, true);
  const current = bots.read(stale.id);
  assert.notEqual(current.generationId, stale.generationId, 'restore must forward the previous generation authority');
  assert.equal(bots.write(stale), false);
  const next = { ...current, generationId: 'fixture-next-generation' };
  assert.equal(bots.write(next, { previousGeneration: current.generationId }), true);
  assert.equal(bots.read(stale.id).generationId, next.generationId);
});
