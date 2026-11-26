#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

// flock is released by the kernel even after SIGKILL: no stale PID-lock races.
const directory = resolve(process.argv[2] ?? '');
if (!process.argv[2]) throw new Error('Usage: node service.mjs <private-data-directory>');
mkdirSync(directory, { recursive: true, mode: 0o700 });
const writer = spawn('flock', ['--nonblock', '--conflict-exit-code', '73', '--no-fork', `${directory}/writer.lock`,
  process.execPath, new URL('./writer.mjs', import.meta.url).pathname, directory], { stdio: 'inherit' });
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => writer.kill(signal));
// A service started for one command (a chat move) ends with that command, even when it is killed: otherwise its writer outlives
// it, holds the record, and the next move races it.
const parent = Number(process.env.TC_CORE_PARENT_PID) || 0;
if (parent) { const watch = setInterval(() => { if (process.ppid !== parent) { clearInterval(watch); writer.kill('SIGTERM'); } }, 200); watch.unref(); }
writer.on('error', error => { console.error(error.message); process.exitCode = 1; });
writer.on('exit', (code, signal) => {
  if (code === 73) console.error('WRITER_ALREADY_RUNNING');
  process.exitCode = code ?? (signal ? 1 : 0);
});
