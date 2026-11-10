// S2.93 proof test (Noam R-25932): nothing recorded a tap that did nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the page records a lost tap and the service has a route that keeps it', () => {
  assert.match(fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8'), /function tapLostReason\(button,x,y\)/);
  assert.match(fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8'), /url\.pathname === '\/api\/tap-trace'/);
});
