import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('S2.64: the running-agents list the chat bar reads carries a progress record per live terminal', () => {
  const server = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  const route = server.slice(server.indexOf("'/api/bot-processes'"), server.indexOf("'/api/work-terminals'"));
  assert.match(route, /buildTerminalProgress\(/, 'each process is given its progress record');
  assert.match(route, /progress \}/, 'and returns it');
});
