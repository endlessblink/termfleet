#!/usr/bin/env node
// The one door to the project board's claims (S2.123). Works in any git project, from any of its worktrees.
//   door.mjs claim   --owner <name> [--task <id>] [--session <id>] [--worktree <dir>] [--branch <name>] [--main]
//   door.mjs release --owner <name> --how shipped|let-go|handed [--to <name>] [--worktree <dir>] [--branch <name>] [--task <id>]
//   door.mjs claims            open claims (who, task, worktree, branch, since)
//   door.mjs who <path>        who holds the worktree that path is in
// Worktree and branch default to where the command is run. A refusal exits 3 and names the holder.
import { openBoard, locate } from './board.mjs';

const [command, ...rest] = process.argv.slice(2);
const flags = new Map(), positional = [];
for (let i = 0; i < rest.length; i++) {
  if (!rest[i].startsWith('--')) { positional.push(rest[i]); continue; }
  const key = rest[i].slice(2);
  if (key === 'main') { flags.set(key, true); continue; }
  flags.set(key, rest[++i]);
}
const say = (line) => process.stdout.write(`${line}\n`);
const when = (t) => new Date(t).toISOString().replace('T', ' ').slice(0, 16);
let board;
try {
  board = openBoard();
  const here = locate();
  if (command === 'claim') {
    const worktree = flags.get('worktree') || (flags.has('branch') ? null : here.worktree);
    const c = board.claim({ owner: flags.get('owner'), task: flags.get('task') || null, session: flags.get('session') || null,
      worktree, branch: flags.get('branch') || (flags.has('worktree') ? null : here.branch) });
    say(`claimed ${c.task || ''} for ${c.owner}: worktree ${c.worktree || '-'}, branch ${c.branch || '-'}, since ${when(c.since)}`);
  } else if (command === 'release') {
    const hasTarget = flags.has('worktree') || flags.has('branch') || flags.has('task');
    const r = board.release({ owner: flags.get('owner'), how: flags.get('how'), to: flags.get('to') || null, task: flags.get('task') || null,
      worktree: flags.get('worktree') || (hasTarget ? null : here.worktree), branch: flags.get('branch') || null });
    say(`released ${r.released.task || ''} (${r.released.how || r.released.releasedHow})${r.next ? `; now held by ${r.next.owner}` : ''}`);
  } else if (command === 'claims') {
    const open = board.openClaims();
    if (!open.length) say('no open claims');
    for (const c of open) say(`${c.owner}\t${c.task || '-'}\t${c.worktree || '-'}\t${c.branch || '-'}\tsince ${when(c.since)}`);
  } else if (command === 'who') {
    const c = board.holderOf({ path: positional[0] || here.worktree });
    say(c ? `${c.owner} (${c.task || 'no task'}) since ${when(c.since)}` : 'nobody holds it');
  } else {
    say('Use: claim | release | claims | who'); process.exitCode = 2;
  }
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = error.holder ? 3 : 1;
} finally { board?.close(); }
