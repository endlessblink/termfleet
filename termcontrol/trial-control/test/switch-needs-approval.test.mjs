import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TrialSwitch } from '../switch.mjs';

test('turning on is refused without approval and changes nothing; turning off and status are never gated', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sw-appr-'));
  let touched = 0;
  const adapter = new Proxy({}, { get: () => async () => { touched++; return {}; } });
  const control = new TrialSwitch({ directory, adapter, mayStart: async () => false });
  await assert.rejects(() => control.command('on'), /not approved yet/);
  assert.equal(touched, 0, 'the old chat was not touched');
  assert.equal(control.read().mode, 'off');
  const status = await control.command('status');
  assert.equal(status.enabled, false);
});
