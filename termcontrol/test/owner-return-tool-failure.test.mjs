import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { issueBotCaller } from '../../scripts/lib/bot-caller.mjs';

// 7 Nov (Income-Zen bot): one refused "termfleet-team start" and a few failed searches left the owner assignment blocked for ever, so every retry said
// "the exact original owner assignment is no longer available". Only a failure that could have left an effect may block the return.
async function turnWith(t, tools) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-owner-tool-failure-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const authority = { base: path.join(root, 'callers') };
  const bots = new Bots({ dir: path.join(root, 'bots'), fill: () => null, providerGate: () => {}, callerIssuer: input => issueBotCaller(input, authority),
    run: async (runner, _text, { onEvent }) => {
      onEvent({ session: 'parent-session' });
      tools.forEach((tool, i) => { onEvent({ step: { id: `t${i}`, name: 'command_execution', input: { command: tool.command } } }); onEvent({ outcome: { id: `t${i}`, name: 'command_execution', ok: tool.ok, ...(tool.denied ? { denied: true } : {}) } }); });
      return { text: 'The task remains in progress.' };
    } });
  bots.ownerWordsBase = path.join(root, 'owner'); bots.requirementsDir = path.join(root, 'requests'); bots.preflight = () => ({ ok: true });
  bots.terminalDigest = () => ''; bots.liveNow = () => null; bots.returnIfReset = () => {}; bots.freshStartIfFull = () => {};
  const { bot } = bots.create({ name: 'Tool failure fixture', cwd: root, provider: 'codex', fallback: null });
  bots.send(bot.id, 'Start a helper session for this project and report back.', { owner: true, sendId: 'original' });
  for (let n = 0; n < 400 && bots.running.has(bot.id); n++) await new Promise(r => setTimeout(r, 5));
  assert.equal(bots.running.has(bot.id), false);
  const claim = bots.read(bot.id).ownerTaskReturn;
  return { state: claim?.state, grant: claim?.helperReturn?.state };
}
const wrap = c => `/bin/bash -lc '/home/x/.cargo/bin/lean-ctx -c "${c}"'`;
test('failed searches and a start refused before any launch leave the owner assignment usable for a retry', async t => {
  const r = await turnWith(t, [{ command: wrap("rg -n 'a|b' /nonexistent"), ok: false }, { command: wrap('termfleet-team start --provider codex --project-id p1 --json'), ok: false }]);
  assert.notEqual(r.state, 'blocked'); assert.notEqual(r.grant, 'blocked');
});
test('a failed command that could have changed something, or a denied one, still blocks the return', async t => {
  assert.equal((await turnWith(t, [{ command: 'rm -rf /tmp/some-dir', ok: false }])).state, 'blocked');
  assert.equal((await turnWith(t, [{ command: 'rg x', ok: false, denied: true }])).state, 'blocked');
});
