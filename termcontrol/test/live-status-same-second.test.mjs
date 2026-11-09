// 10 Nov 00:05: the status line said NOT LIVE right after a ship. The release was built at 22:04:58.021 and the service
// restarted at 22:04:58 (its start time comes in whole seconds), so the restart read as older than the build.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { liveFacts } from '../../scripts/lib/live-status.mjs';

function home(t, builtAt) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-live-facts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'release/scripts'), { recursive: true }); fs.mkdirSync(path.join(dir, '.local/bin'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'release/scripts/termfleet-team.mjs'), '');
  fs.writeFileSync(path.join(dir, 'release/release-info.json'), JSON.stringify({ commit: 'abc', builtAt }));
  fs.symlinkSync(path.join(dir, 'release/scripts/termfleet-team.mjs'), path.join(dir, '.local/bin/termfleet-team'));
  return dir;
}
const run = (startedSeconds) => (cmd) => { if (cmd === 'systemctl') return 'Tue 2026-11-10 00:04:58 IST\n'; if (cmd === 'date') return `${startedSeconds}\n`; throw new Error('no app window'); };

test('a restart in the same second as the build counts as restarted; a restart before the build does not', (t) => {
  const built = '2026-11-09T22:04:58.021Z', second = Math.floor(Date.parse(built) / 1000);
  assert.equal(liveFacts({ home: home(t, built), run: run(second) }).bridgeLoaded, true);
  assert.equal(liveFacts({ home: home(t, built), run: run(second - 1) }).bridgeLoaded, false);
});
