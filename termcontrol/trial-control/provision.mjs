#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, chmodSync, renameSync, unlinkSync, openSync, fsyncSync, closeSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkModel } from '../runner/provider.mjs';
import { TRIAL_BOT_ID } from './switch.mjs';

// Run after the reviewed history import, with its private core stopped. Never
// modify a live core's source identities or import manifest.
function atomic(path, data) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  const fd = openSync(temporary, 'wx', 0o600);
  try { writeFileSync(fd, JSON.stringify(data)); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(temporary, path);
  const dir = openSync(dirname(path), 'r'); try { fsyncSync(dir); } finally { closeSync(dir); }
}
export async function provision({ botId = TRIAL_BOT_ID, botName = 'health-coach', directory, cwd, provider = 'claude', model = 'sonnet', helpers = 16 }) {
  directory = resolve(directory); cwd = resolve(cwd); checkModel(provider, model);
  if (!existsSync(cwd) || (existsSync(join(directory, 'runtime.json')) && !existsSync(join(directory, 'provision-pending.json')))) throw Error('Choose a fresh imported record');
  // The kernel lock, rather than socket existence, excludes a starting writer.
  const holder = spawn('flock', ['-n', '-E', '73', join(directory, 'writer.lock'), process.execPath, '-e', 'process.stdout.write("locked\\n");process.stdin.resume();'], { stdio: ['pipe', 'pipe', 'pipe'] });
  holder.stderr.resume();
  const acquired = await new Promise((done, reject) => { holder.once('error', reject); holder.stdout.once('data', () => done(true)); holder.once('exit', code => code === 73 ? done(false) : reject(Error('Provision lock failed'))); });
  if (!acquired) throw Error('Stop the private core before provisioning');
  try {
  const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
  const config = JSON.parse(readFileSync(join(directory, 'config.json'), 'utf8'));
  if (manifest.botId !== botId || !manifest.owner || !manifest.snapshot || !existsSync(join(directory, 'record.sqlite')) || !config.sources?.some(source => source.id === manifest.owner.id)) throw Error('Verified import of this bot required');
  if (!Number.isSafeInteger(helpers) || helpers < 1 || helpers > 64) throw Error('Invalid helper pool');
  const source = (role, sender) => ({ id: randomUUID(), conversation: manifest.owner.conversation, run: randomUUID(), sender, role, token: randomUUID() });
  const pending = join(directory, 'provision-pending.json');
  let transaction;
  if (existsSync(pending)) {
    transaction = JSON.parse(readFileSync(pending, 'utf8'));
    if (transaction.runtime.helpers !== helpers || transaction.runtime.historySnapshot !== manifest.snapshot || transaction.runtime.cwd !== cwd || transaction.runtime.provider !== provider || transaction.runtime.model !== model || ![JSON.stringify(transaction.before), JSON.stringify(transaction.after)].includes(JSON.stringify(config))) throw Error('Pending provision differs; inspect retained transaction');
  } else {
    if (config.sources.some(item => !['owner', 'importer'].includes(item.role))) throw Error('Execution sources already provisioned');
    transaction = { before: config, after: { ...config, sources: [...config.sources, source('bot', botName), ...Array.from({ length: helpers }, (_, i) => source('agent', `${botName}-helper-${i + 1}`))] }, runtime: { version: 1, bot: botId, cwd, provider, model, helpers, historySnapshot: manifest.snapshot } };
    atomic(pending, transaction);
  }
  chmodSync(directory, 0o700);
  atomic(join(directory, 'config.json'), transaction.after);
  atomic(join(directory, 'runtime.json'), transaction.runtime);
  const fd = openSync(directory, 'r'); try { fsyncSync(fd); } finally { closeSync(fd); }
  unlinkSync(pending);
  return { bot: botId, source: 'record-core/1', enabled: false, helpers };
  } finally { const exited = once(holder, 'exit'); holder.stdin.end(); await exited; }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [directory, cwd, provider, model] = process.argv.slice(2);
  if (!directory || !cwd) throw Error('Usage: node provision.mjs <imported-private-directory> <working-directory> [claude|codex] [model]');
  console.log(JSON.stringify(await provision({ directory, cwd, provider, model })));
}
