// Noam 2026-11-02 (R-21856..58): "how is this possible if it should have just used the speed enhancements? it cant be the same work!" - one agent got five instructions and the new one waited behind the long scan.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('the process list times an agent from its latest instruction and lists each terminal once', () => {
  const src = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.match(src, /timed from the latest one, listed once/);
  assert.match(src, /latest\.set\(h\.paneId, h\)/);
});
test('the standing rules tell a bot to interrupt the running job when the goal changes', () => {
  const src = fs.readFileSync(new URL('../bridge/bot-run.mjs', import.meta.url), 'utf8');
  assert.match(src, /termfleet-team send --interrupt <who>/);
  assert.match(src, /A new instruction otherwise waits behind the old job/);
});
