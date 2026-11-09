// S2.95 regression (Noam R-25979, measured 9 Nov: 15-24 s of every bot turn went to loading the conversation again).
// A bot switched to the always-on engine must not start a one-shot run for its message.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBrain } from '../bridge/bots.mjs';

test('a switched-on bot answers through the always-on engine, with no one-shot run and one conversation load for two messages', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-engine-wire-'));
  t.after(async () => { try { (await import('../bridge/codex-engine.mjs')).codexEngines.stopAll(); } catch { /* the version without the engine */ } fs.rmSync(dir, { recursive: true, force: true }); });
  const log = path.join(dir, 'engine.log');
  const bot = { id: 'wire-bot', name: 'Wire bot', provider: 'codex', cwd: dir, sessions: { codex: 'thread-1' } };
  const options = { bins: { codex: fileURLToPath(new URL('./fixtures/fake-codex-engine.mjs', import.meta.url)) }, logPath: path.join(dir, 'last-run.log'), onUsage: () => {},
    env: { ...process.env, TC_CODEX_ENGINE: 'all', TERMFLEET_GENTLE_BRAINS: '0', FAKE_ENGINE_LOG: log, TC_CONFIG_DIR: dir } };
  const first = await runBrain(bot, 'one', options);
  const second = await runBrain(bot, 'two', options);
  const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [];
  assert.equal(lines.filter((l) => l === 'exec').length, 0, 'no one-shot run');
  assert.equal(lines.filter((l) => l.startsWith('resume')).length, 1, 'the conversation is loaded once for both messages');
  assert.match(String(first.text), /^Engine answer 1/); assert.match(String(second.text), /^Engine answer 2/);
});
