// Content-free preservation receipt. Private message bodies are never parsed or printed.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const [canonical, output] = process.argv.slice(2);
assert.ok(path.isAbsolute(canonical || '') && path.isAbsolute(output || ''));
const config = path.join(os.homedir(), '.config/termcontrol');
const data = path.join(os.homedir(), '.local/share');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const files = [];
async function fingerprint(file) {
  if (!fs.existsSync(file)) return;
  assert.ok(fs.lstatSync(file).isFile(), 'authority input must be a regular file');
  const before = fs.statSync(file), digest = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) digest.update(chunk);
  const after = fs.statSync(file);
  assert.equal(before.size + ':' + before.mtimeMs, after.size + ':' + after.mtimeMs, 'authority changed during fingerprint');
  files.push({ file, sha256: digest.digest('hex'), bytes: before.size });
}
async function directory(folder, pattern) {
  if (!fs.existsSync(folder)) return;
  for (const name of fs.readdirSync(folder).sort()) if (pattern.test(name)) await fingerprint(path.join(folder, name));
}
const bots = [];
for (const id of fs.readdirSync(path.join(config, 'bots')).filter(id => /^[a-f0-9]{12}$/.test(id)).sort()) {
  const folder = path.join(config, 'bots', id), file = path.join(folder, 'bot.json');
  const bot = JSON.parse(fs.readFileSync(file, 'utf8'));
  bots.push({ id, sessions_sha256: hash(JSON.stringify(bot.sessions ?? null)),
    queued: bot.queued?.length || 0, queued_sha256: hash(JSON.stringify(bot.queued ?? [])),
    inflight: Boolean(bot.inflight), retry: Boolean(bot.retry), provider_switch: Boolean(bot.providerSwitch) });
  for (const name of ['bot.json', 'chat.jsonl']) await fingerprint(path.join(folder, name));
}
for (const name of ['automatic-actions.paused', 'routines.json', 'rooms.json', 'asks-dismissed.json', 'waiting-seen.json']) await fingerprint(path.join(config, name));
await directory(path.join(config, 'automatic-operations'), /\.(?:pending|receipt)\.json$/);
await directory(path.join(data, 'terminal-workspace/held-messages'), /\.jsonl(?:\.[a-z-]+)?$/);
await fingerprint(path.join(data, 'termfleet/requirements/ledger.jsonl'));
const { requestDaemon, defaultDaemonSocket, daemonStatus } = await import(pathToFileURL(path.join(canonical, 'scripts/termfleetctl.mjs')));
const response = await requestDaemon({ type: 'listSessions' }, defaultDaemonSocket());
assert.equal(response.ok, true, 'daemon metadata inventory required');
const status = await daemonStatus();
const sessions = response.value.sessions.map(session => ({ id: session.id, pid: session.pid, run: session.runtimeRunId })).sort((a, b) => a.id.localeCompare(b.id));
const result = { observed_at: new Date().toISOString(), bots, files, sessions,
  daemon: { pid: status.pid, build: status.buildId },
  method: 'Read-only metadata and streaming byte fingerprints; no private text is parsed or exported, no providers or terminal input.' };
fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
console.log(JSON.stringify({ observed_at: result.observed_at, bots: bots.length,
  queued: bots.reduce((sum, bot) => sum + bot.queued, 0), inflight: bots.filter(bot => bot.inflight).length,
  retry: bots.filter(bot => bot.retry).length, provider_switch: bots.filter(bot => bot.provider_switch).length,
  protected_files: files.length, sessions: sessions.length, daemon: result.daemon, receipt: output }));
