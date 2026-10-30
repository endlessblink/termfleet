// A bot run must not leave processes behind: a leftover daemon held 1 GB for 6 days (found 2026-10-30).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runBrain } from '../bridge/bots.mjs';

const hasScopes = spawnSync('systemd-run', ['--user', '--scope', '--quiet', 'true']).status === 0;

test('when a bot run ends, whatever it started in the background ends with it', { skip: !hasScopes && 'no user systemd', timeout: 60000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-leftover-'));
  const marker = path.join(dir, 'leftover.pid');
  const brain = path.join(dir, 'codex');
  // Starts a detached background sleeper (like a daemon), then answers and exits.
  fs.writeFileSync(brain, `#!/bin/sh
setsid sleep 300 >/dev/null 2>&1 < /dev/null &
echo $! > ${marker}
echo '{"type":"thread.started","thread_id":"leftover-test"}'
echo '{"type":"item.completed","item":{"type":"agent_message","text":"done"}}'
echo '{"type":"turn.completed"}'
`, { mode: 0o755 });
  const bot = { id: 'leftover01', name: 'Leftover', provider: 'codex', cwd: dir, sessions: {} };
  await runBrain(bot, 'hello', { bins: { codex: brain }, extras: {}, env: { ...process.env, TERMFLEET_GENTLE_BRAINS: '1' }, timeoutMs: 30000, idleMs: 30000 });
  const pid = Number(fs.readFileSync(marker, 'utf8'));
  let alive = true;
  for (let i = 0; i < 50 && alive; i++) { try { process.kill(pid, 0); await new Promise((r) => setTimeout(r, 100)); } catch { alive = false; } }
  if (alive) try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(alive, false, 'the background process outlived the bot run');
});
