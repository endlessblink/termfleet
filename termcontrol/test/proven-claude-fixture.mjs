import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

/**
 * S2.88: a disposable stand-in that passes Claude's real identity proof. It is only a Node timer named
 * like the agent; its record, in a temp folder, names its own process id, start time and conversation.
 * No provider binary, model or real terminal. Returns the process (stop it after the test), the folder
 * for TC_CLAUDE_SESSIONS_DIR and the fields a fake terminal service must list for a running terminal.
 */
export function provenClaude(root, paneId, sessionId) {
  const dir = path.join(root, 'claude-sessions');
  fs.mkdirSync(dir, { recursive: true });
  const stub = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { argv0: '/fixture/claude', env: { ...process.env, TERMFLEET_PANE_ID: paneId }, stdio: 'ignore' });
  const procStart = startTimeOf(stub.pid);
  const record = (extra = {}) => fs.writeFileSync(path.join(dir, `${stub.pid}.json`), JSON.stringify({ pid: stub.pid, sessionId, procStart, ...extra }));
  record();
  return { stub, dir, record, session: { pid: stub.pid, lastExit: null, runtimeRunId: 'fixture-run' } };
}

/** The start time the system itself reports for a process. */
export function startTimeOf(pid) {
  return fs.readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^[\s\S]*\) /, '').trim().split(/\s+/)[19];
}
