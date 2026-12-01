import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('S2.64: the chat hand-off row has a live label slot, filled from the running-agent poll for that terminal', () => {
  assert.match(read('../app/handoff-view.mjs'), /bot-handoff-live[^>]*data-live-pane/);
  assert.match(read('../app/work-dashboard.mjs'), /\.bot-handoff-live/);
  assert.match(read('../bridge/server.mjs'), /return \{ paneId: h\.paneId,/);
});
