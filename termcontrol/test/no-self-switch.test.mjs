import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const bridge = process.env.TC_TEST_SOURCE_ROOT ? path.join(process.env.TC_TEST_SOURCE_ROOT, 'termcontrol/bridge') : fileURLToPath(new URL('../bridge/', import.meta.url));
const server = fs.readFileSync(path.join(bridge, 'server.mjs'), 'utf8');

test('a bridge start or a timer never changes which chat base owns a bot', () => {
  assert.doesNotMatch(server, /TC_TRIAL_AUTOSTART|TC_NEW_BASE_MOVE|new-base-move/, 'no configuration moves a bot by itself');
  assert.doesNotMatch(server, /control\.command\(\s*'(on|off)'/, 'only the signed-in switch request gives the command');
  const pause = fs.readFileSync(path.join(bridge, 'automation-pause.mjs'), 'utf8');
  assert.doesNotMatch(pause, /new-base-move/, 'the removed timer keeps no standing permission');
});
