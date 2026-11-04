import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Bots } from '../../bridge/bots.mjs';
import { Routines } from '../../bridge/routines.mjs';
import { TrialSwitch, TRIAL_BOT_ID as id } from '../switch.mjs';
import { createTrialIntegration } from '../integration.mjs';

for (const mode of ['preparing', 'archived', 'error', 'stopping', 'restoring', 'on']) {
  test(`reopened ${mode} transfer checks the selected fresh worker before restoring old ownership`, async t => {
    const root = mkdtempSync('/tmp/tc-copy-recovery-');
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const directory = join(root, 'control'), recordDirectory = join(root, 'fresh-record');
    mkdirSync(directory); mkdirSync(recordDirectory);
    const bots = new Bots({ dir: join(root, 'bots'), panesNow: async () => [] });
    const bot = { id, name: 'health-coach_dev', provider: 'claude', cwd: root, watches: [], sessions: {} };
    bots.write(bot, { create: true });
    assert.equal(bots.archive(id).ok, true);
    const routines = new Routines({ file: join(root, 'routines.json') });
    const controller = new TrialSwitch({ directory, adapter: {} });
    controller.save({ ...controller.read(), settings: { routines: [], watches: [], bot }, recordDirectory }, mode);
    const marker = join(recordDirectory, 'runtime-worker.json');
    const retained = JSON.stringify({ version: 1, state: 'owned-child-reconciliation-required-after-unclean-exit' });
    writeFileSync(marker, retained, { mode: 0o600 });
    assert.equal(existsSync(join(directory, 'runtime-worker.json')), false);

    // New gateway instance: no borrowed processes, and its default directory is
    // the control root. Recovery must select the durable fresh record itself.
    const reopened = createTrialIntegration({ directory, bots, routines });
    await assert.rejects(reopened.control.command('off'), /stopNew verification refused/);
    assert.equal(reopened.runtime.directory, recordDirectory);
    assert.equal(reopened.control.read().mode, 'error');
    assert.equal(reopened.control.blocksOld(), true);
    assert.equal(existsSync(bots.folder(id)), false);
    assert.equal(existsSync(join(bots.dir, 'archived', id, 'bot.json')), true);
    assert.equal(readFileSync(marker, 'utf8'), retained);
    assert.equal(reopened.runtime.runner, null);
    assert.equal(reopened.runtime.child, null);
  });
}
