import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { call } from '../client.mjs';
import { privateWorkspace } from './snapshot.mjs';

export async function startPrivateCore(directory, manifest) {
  privateWorkspace(directory);
  const child = spawn(process.execPath, [new URL('../service.mjs', import.meta.url).pathname, directory], { stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, TC_CONFIG_DIR: directory, TC_CLAUDE_BIN: '/nonexistent/import-no-ai', TC_CODEX_BIN: '/nonexistent/import-no-ai' } });
  let logs = '';
  child.stdout.on('data', chunk => { logs += chunk; }); child.stderr.on('data', chunk => { logs += chunk; });
  const stop = async () => { if (child.exitCode !== null) return; const exited = once(child, 'exit'); child.kill('SIGTERM'); await exited; };
  try {
    for (let attempt = 0; attempt < 300; attempt++) {
      if (child.exitCode !== null) throw new Error(`PRIVATE_CORE_EXITED: ${logs}`);
      try { if ((await call(directory, manifest.owner.token, 'GET', '/health')).status === 200) return stop; } catch { /* socket not ready */ }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('PRIVATE_CORE_START_TIMEOUT');
  } catch (error) { await stop(); throw error; }
}
