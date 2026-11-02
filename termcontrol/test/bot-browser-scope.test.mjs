// Noam 2026-11-02 (R-22746, S2.30): "this browser build up is bad ... address it structurally". The bots' shared Chrome was started detached INSIDE the bridge's service,
// so a bridge restart either killed or could not get past it (chat down at 10:20, 16:03 and 19:04). It now lives in its OWN systemd scope: it survives bridge restarts
// (its logged-in sessions are kept) and can never block one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BotBrowser } from '../bridge/bot-browser.mjs';
const fakeChild = () => ({ on() {}, unref() {} });
test('the bots\' Chrome is started in its own systemd scope, not inside the bridge\'s service', async () => {
  const calls = [];
  const b = new BotBrowser({ binary: '/usr/bin/google-chrome', profile: '/tmp/tf-bb-profile', scope: true, launch: (cmd, args) => { calls.push({ cmd, args }); return fakeChild(); }, waitMs: 1 });
  b.status = async () => ({ running: calls.length > 0 });
  await b.launchHere();
  assert.equal(calls[0].cmd, 'systemd-run');
  assert.ok(calls[0].args.includes('--user') && calls[0].args.includes('--scope'));
  assert.ok(calls[0].args.some((a) => /^--unit=termfleet-bot-browser-/.test(a)));
  assert.ok(calls[0].args.includes('/usr/bin/google-chrome'));
  assert.ok(calls[0].args.some((a) => /^-p$|MemoryMax=/.test(a)), 'with a memory cap');
});
test('without systemd the old direct start still works', async () => {
  const calls = [];
  const b = new BotBrowser({ binary: '/usr/bin/google-chrome', profile: '/tmp/tf-bb-profile', scope: false, launch: (cmd, args) => { calls.push({ cmd, args }); return fakeChild(); }, waitMs: 1 });
  b.status = async () => ({ running: calls.length > 0 });
  await b.launchHere();
  assert.equal(calls[0].cmd, '/usr/bin/google-chrome');
});
