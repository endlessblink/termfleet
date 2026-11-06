// S2.41: a silent spawn listener names the layer that is down (window loading, poll failing, no window signal) instead of one vague "not listening".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listenerVerdict, windowState } from '../../scripts/termfleet-child.mjs';
const dirWith = (state, ageMs) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-win-'));
  if (state) fs.writeFileSync(path.join(dir, '.window-state'), JSON.stringify({ state, updatedAt: Date.now() - ageMs }));
  return dir;
};
test('a fresh polling signal means polling, whatever the window state says', () => {
  assert.equal(listenerVerdict(100, null), 'polling');
});
test('silent poller plus a fresh "loading" window state is named as a loading window', () => {
  assert.equal(listenerVerdict(Infinity, windowState(dirWith('loading', 500))), 'window-loading');
});
test('a failing poll and a window that stopped reporting are told apart', () => {
  assert.equal(listenerVerdict(Infinity, windowState(dirWith('failed', 500))), 'poll-failing');
  assert.equal(listenerVerdict(Infinity, windowState(dirWith('loading', 60000))), 'window-gone');
  assert.equal(listenerVerdict(Infinity, windowState(dirWith(null, 0))), 'window-silent');
});
test('the failing poll names its reason from the window state', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-win-'));
  fs.writeFileSync(path.join(dir, '.window-state'), JSON.stringify({ state: 'failed', updatedAt: Date.now(), reason: 'child_listener_target_untrusted' }));
  assert.equal(windowState(dir).reason, 'child_listener_target_untrusted');
  assert.equal(listenerVerdict(Infinity, windowState(dir)), 'poll-failing');
});
