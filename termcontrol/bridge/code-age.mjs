// When the code in a folder last changed: its newest commit. Null when the folder is no git checkout or git cannot say.
// (Kept out of bots.mjs: launching programs there belongs to the run piece alone.)
//
// S2.164: these folders are bots' folders and can sit on a drive that stops answering. git is never run on the
// bridge's thread for them: a git stuck on a drive that does not answer may not even end on its time limit, and the
// bridge would stop for every bot (seen in the full usable run, 7 Dec: a turn of the book bot started 15 s after its
// folder had last answered). Both answers below come from the folder helper (folder-probe.mjs), which waits for git
// on its own thread and never longer than its limit; a drive that stops answering is marked there.
import { folders as sharedFolders } from './folder-probe.mjs';

export function lastCommitAt(folder, { folders = sharedFolders } = {}) {
  return folders.git(folder)?.lastCommitAt ?? null;
}

// The save state for a bot's hand-over note: what the folder helper last saw (learnBotFolders asks it at each turn
// and chat open); git is never run on the bridge's thread for it.
export function gitSnapshot(cwd, { folders = sharedFolders } = {}) {
  return folders.git(cwd);
}
