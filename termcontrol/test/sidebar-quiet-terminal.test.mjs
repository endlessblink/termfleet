import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('R-25215/6: the sidebar keeps listing a requested terminal that is quiet (stuck) or unconfirmed (unknown)', () => {
  const server = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  const route = server.slice(server.indexOf("'/api/bot-processes'"), server.indexOf("'/api/work-terminals'"));
  assert.match(route, /'waiting', 'stuck', 'unknown'\]\.includes\(stateOf\(pane\)\)/);
});
