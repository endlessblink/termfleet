// Shared by the phone-app tests that start their own bridge.
// Paths come from this file, never from the folder the tests were started in:
// run from termcontrol/ the old path.resolve('.') named files that do not exist,
// the bridge never came up, and the tests failed with a bare "fetch failed".
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repo = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const bridgeServer = fileURLToPath(new URL('../bridge/server.mjs', import.meta.url));

// Starts the bridge with the caller's options. Its error output is kept, and if the
// bridge exits on its own (not killed by the test) that output is printed, so a
// bridge that cannot start says why instead of leaving only "fetch failed".
export function spawnBridge(options = {}) {
  const child = spawn(process.execPath, [bridgeServer], { ...options, stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
  // Programs the bridge starts inherit this pipe and can outlive it; unref so an open
  // pipe never keeps the test run alive after the test has killed the bridge.
  child.stderr.unref();
  child.on('exit', (code, signal) => {
    if (signal === 'SIGKILL' || signal === 'SIGTERM' || signal === 'SIGINT') return;
    // A short pause lets the last error lines arrive before they are printed.
    setTimeout(() => console.error(`the bridge exited on its own (code ${code})${stderr ? `:\n${stderr}` : ' with no error output'}`), 200).unref();
  });
  return child;
}
