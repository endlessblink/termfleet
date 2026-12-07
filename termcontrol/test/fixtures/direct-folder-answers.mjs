// Test-only (S2.164). In the bridge, file and folder questions are answered by the folder-probe helper, off the
// bridge's thread, and code reads the kept answers (folder-probe.mjs). Unit tests of the link, picture and folder
// RULES (which file may be shown, which link is signed) are not about that mechanism, so they let the shared probe
// answer directly from the test's own temporary folders. The mechanism itself is proven by
// folder-probe.test.mjs and bot-folder-hang-process.test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { folders } from '../../bridge/folder-probe.mjs';
import { readArtifactFile } from '../../bridge/bot-artifact-file.mjs';

export function useDirectFolderAnswers() {
  folders.fact = (p) => {
    try {
      const real = fs.realpathSync(path.resolve(String(p || '/')));
      const st = fs.statSync(real);
      return { state: 'ok', real, kind: st.isFile() ? 'file' : st.isDirectory() ? 'dir' : 'other', size: st.size, ino: st.ino, dev: st.dev };
    } catch { return { state: 'missing' }; }
  };
  folders.artifact = (cwd, raw) => readArtifactFile(path.resolve(String(cwd || '/')), raw, false);
}
