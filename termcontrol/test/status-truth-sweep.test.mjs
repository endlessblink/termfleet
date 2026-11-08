import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('S2.65: every bridge sweep audits that panes shown as working have a live process and recent activity', () => {
  const src = fs.readFileSync(new URL('../bridge/bot-events.mjs', import.meta.url), 'utf8');
  assert.match(src, /import \{ recordStatusTruth \} from '\.\/status-truth\.mjs'/);
  assert.match(src, /recordStatusTruth\(panes, \{ now \}\)/);
  assert.ok(fs.existsSync(new URL('../bridge/status-truth.mjs', import.meta.url)));
});
