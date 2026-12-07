// S2.164 / TF-265 (P0): one project drive that stops answering froze every bot (live 7 Dec 2026, 00:34-01:00:
// the D drive hung; the bridge's only thread waited in a file call on the book bot's extra folder, and every chat,
// the bot list and the sign-in page stopped answering for about 25 minutes).
//
// Real path: a real bridge from this checkout, two real bots over HTTP, and a folder that truly stops answering
// (a FUSE mount whose server never answers, fixtures/hang-folder.py). It runs inside a private user + network +
// mount namespace, so the hanging mount, the bridge and its receipts are invisible to the rest of the machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

function runScenario() {
  // The bridge keeps caller receipts under the account's home (os.userInfo()); inside the namespace that is
  // /root, so a private folder is mounted there.
  const privateRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-hang-root-'));
  try {
    const r = spawnSync('unshare', ['-rnm', 'sh', '-c', 'ip link set lo up && mount --bind "$TF_HANG_PRIVATE_ROOT" /root && exec "$@"', 'sh',
      process.execPath, path.join(HERE, 'fixtures', 'bot-folder-hang-scenario.mjs')],
    { encoding: 'utf8', timeout: 150000, env: { ...process.env, TF_HANG_SANDBOX: '1', TF_HANG_PRIVATE_ROOT: privateRoot } });
    const line = String(r.stdout || '').split('\n').find((l) => l.startsWith('RESULT '));
    return { status: r.status, stderr: String(r.stderr || '').slice(-1500), result: line ? JSON.parse(line.slice(7)) : null };
  } finally { fs.rmSync(privateRoot, { recursive: true, force: true }); }
}

test('a bot folder that stops answering marks only that bot: other bots open and answer, the bot list answers, and the affected bot says so in Hebrew', { timeout: 170000 }, (t) => {
  const probe = spawnSync('unshare', ['-rnm', 'true']);
  if (probe.status !== 0) { t.skip('private namespaces are not available on this machine'); return; }
  const { status, stderr, result } = runScenario();
  assert.equal(status, 0, `scenario process failed: ${stderr}`);
  assert.ok(result, `scenario printed no result: ${stderr}`);
  assert.equal(result.error, undefined, `scenario broke: ${result.error}`);
  const s = Object.fromEntries(result.steps.map((x) => [x.name, x]));
  assert.equal(s['drive-hangs']?.hung, true, 'the stand-in folder really stops answering');
  assert.equal(s['other-bot-opens']?.ok, true, `another bot's chat did not open within 4 s while one bot's folder hung (${s['other-bot-opens']?.error || ''})`);
  assert.equal(s['other-bot-answers']?.sent?.ok, true, `sending to another bot was not accepted while one bot's folder hung (${s['other-bot-answers']?.sent?.error || s['other-bot-answers']?.sent?.status})`);
  assert.equal(s['other-bot-answers']?.answered, true, "another bot's answer did not arrive within 10 s while one bot's folder hung");
  assert.equal(s['bot-list']?.ok, true, 'the bot list did not answer while one bot folder hung');
  assert.equal(s['affected-bot']?.status, 200, `the affected bot's own chat did not open (${s['affected-bot']?.error || ''})`);
  assert.ok(s['affected-bot']?.notice, 'the affected bot shows no plain Hebrew line saying its folder is not answering');
  assert.equal(s['write-to-stuck-bot']?.toBook?.ok, true, `a message to the stuck bot was not accepted (${s['write-to-stuck-bot']?.toBook?.error || ''})`);
  assert.equal(s['write-to-stuck-bot']?.stillAnswering?.ok, true, `after writing to the stuck bot, the bridge stopped answering (${s['write-to-stuck-bot']?.stillAnswering?.error || ''})`);
});
