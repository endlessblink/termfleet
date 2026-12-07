// When the code in a folder last changed: its newest commit. Null when the folder is no git checkout or git cannot say.
// (Kept out of bots.mjs: launching programs there belongs to the run piece alone.)
//
// S2.164: these folders are bots' folders and can sit on a drive that stops answering. git is only started for a
// folder the folder-probe helper found answering, and it is told the folder (-C) while being started from '/', so
// starting it never waits on that drive; its own time limit ends it if the drive stops mid-way.
import { execFileSync } from 'node:child_process';
import { folders as sharedFolders } from './folder-probe.mjs';

const answering = (folder, folders) => { const f = folders.fact(String(folder || '')); return f.state === 'ok' && f.kind === 'dir'; };
const git = (args, timeout) => execFileSync('git', args, { cwd: '/', encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'] });

export function lastCommitAt(folder, { folders = sharedFolders } = {}) {
  if (!answering(folder, folders)) return null;
  try { return Number(git(['-C', String(folder), 'log', '-1', '--format=%ct'], 3000).trim()) * 1000 || null; }
  catch { return null; }
}

// The save state for a bot's hand-over note: what the folder helper last saw (learnBotFolders asks it at each turn
// and chat open); git is never run on the bridge's thread for it.
export function gitSnapshot(cwd, { folders = sharedFolders } = {}) {
  return folders.git(cwd);
}
