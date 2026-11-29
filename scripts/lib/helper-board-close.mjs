// Thin client of the installed board. Mutations go through its door, never a
// second claim index. A closure outcome is not a successful/merged work result.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
const installed = () => path.join(os.userInfo().homedir, '.local/share/master-plan/board');

export async function boardClosePlan(pane, helper, { directory = installed() } = {}) {
  const git = spawnSync('git', ['-C', pane.cwd || '', 'rev-parse', '--show-toplevel'], { encoding: 'utf8', timeout: 2000 });
  if (git.status !== 0) {
    if (!git.error && git.status === 128 && /not a git repository/i.test(git.stderr || '')) return { needed: false };
    throw Error('Project identity check unavailable; board ownership was not bypassed.');
  }
  if (!fs.existsSync(path.join(directory, 'board.mjs'))) throw Error('Board unavailable; cannot check the helper claim.');
  const { locate, boardFileFor } = await import(pathToFileURL(path.join(directory, 'board.mjs')).href);
  const project = locate(pane.cwd), file = boardFileFor(project.common);
  if (!fs.existsSync(file)) return { needed: false };
  const board = new DatabaseSync(file, { readOnly: true });
  try {
    const request = helper.starterRequestId, session = helper.boardSession || pane.sessionId;
    const raw = request ? board.prepare("SELECT value FROM records WHERE kind='helper-run' AND key=?").get(request) : null;
    const run = raw ? JSON.parse(raw.value) : null;
    const claim = session ? board.prepare('SELECT id FROM claims WHERE released IS NULL AND session=? AND worktree=?').get(session, project.worktree) : null;
    if (!run) {
      if (claim) throw Error('Helper claim has no matching launch record; reconcile it through the board before closing.');
      return { needed: false };
    }
    if (run.session === session && run.worktree === project.worktree && run.state === 'released' && !claim
      && helper.outcome && run.result?.resultDigest === createHash('sha256').update(JSON.stringify(helper.outcome)).digest('hex')) return { needed: false };
    if (run.session !== session || run.worktree !== project.worktree || run.state !== 'started' || claim?.id !== run.claimId)
      throw Error('Helper run and board claim no longer match; nothing was closed.');
    return { needed: true, request, session: run.session, claimId: run.claimId, cwd: project.worktree, directory };
  } finally { board.close(); }
}

export function releaseClosedHelper(plan, saved, { run = spawnSync } = {}) {
  if (!plan.needed) return;
  const row = JSON.parse(fs.readFileSync(saved.file, 'utf8'));
  if (row.state !== 'closed' || row.requestId !== plan.request || row.outcome?.session !== plan.session
    || row.outcome?.closure?.daemonAbsent !== true || JSON.stringify(row.outcome) !== JSON.stringify(saved.outcome)) throw Error('Saved close outcome differs; board claim remains held.');
  const receipt = { session: plan.session, resultRef: `${saved.file}#outcome`,
    resultDigest: createHash('sha256').update(JSON.stringify(row.outcome)).digest('hex'), runEnded: true };
  const result = run(process.execPath, [path.join(plan.directory, 'door.mjs'), 'helper', 'finish', '--request', plan.request],
    { cwd: plan.cwd, encoding: 'utf8', input: JSON.stringify(receipt), timeout: 5000, maxBuffer: 65536 });
  if (result.status !== 0) throw Error(`Terminal closed, but its board claim remains held: ${String(result.stderr || 'board did not confirm').trim()}`);
  const confirmed = JSON.parse(result.stdout);
  if (confirmed.state !== 'released' || confirmed.claimId !== plan.claimId || confirmed.result?.resultDigest !== receipt.resultDigest) throw Error('Board release read-back differs.');
}
