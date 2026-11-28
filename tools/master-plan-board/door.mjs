#!/usr/bin/env node
// The one door to the project board's claims (S2.123). Works in any git project, from any of its worktrees.
//   door.mjs claim   --owner <name> [--task <id>] [--session <id>] [--worktree <dir>] [--branch <name>] [--main]
//   door.mjs release --owner <name> --how shipped|let-go|handed [--to <name>] [--worktree <dir>] [--branch <name>] [--task <id>]
//   door.mjs claims            open claims (who, task, worktree, branch, since)
//   door.mjs who <path>        who holds the worktree that path is in
//   door.mjs off | on         the one switch: refusals off (or on again) for every session on this machine at once
//   door.mjs adopt <board>     a repository that moved takes its old board (listed by `claims` when one is found)
//   claim --take-over          take over a claim whose holder shows no sign of life (stale); recorded as expired
// Worktree and branch default to where the command is run. A refusal exits 3 and names the holder.
// Also off for one process: MASTER_PLAN_GATE=off.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openBoard, locate, orphanBoards, adoptBoard } from './board.mjs';
export const offFile = () => path.join(os.homedir(), '.config', 'master-plan', 'gate.off');

const [command, ...rest] = process.argv.slice(2);
const flags = new Map(), positional = [];
for (let i = 0; i < rest.length; i++) {
  if (!rest[i].startsWith('--')) { positional.push(rest[i]); continue; }
  const key = rest[i].slice(2);
  if (key === 'main' || key === 'take-over') { flags.set(key, true); continue; }
  flags.set(key, rest[++i]);
}
const say = (line) => process.stdout.write(`${line}\n`);
const when = (t) => new Date(t).toISOString().replace('T', ' ').slice(0, 16);
let board;
try {
  if (command === 'off' || command === 'on') {
    if (command === 'off') { fs.mkdirSync(path.dirname(offFile()), { recursive: true }); fs.writeFileSync(offFile(), `off since ${new Date().toISOString()}\n`); }
    else fs.rmSync(offFile(), { force: true });
    say(command === 'off' ? 'board refusals are OFF for every session on this machine' : 'board refusals are on');
    process.exit(0);
  }
  if (command === 'adopt') {
    const r = adoptBoard({ from: positional[0] });
    say(`adopted ${positional[0]} as this repository's board (${r.file})`);
    process.exit(0);
  }
  board = openBoard();
  const here = locate();
  if (command === 'claim') {
    const worktree = flags.get('worktree') || (flags.has('branch') ? null : here.worktree);
    const c = board.claim({ owner: flags.get('owner'), task: flags.get('task') || null, session: flags.get('session') || null,
      worktree, branch: flags.get('branch') || (flags.has('worktree') ? null : here.branch), takeOver: flags.has('take-over') });
    if (c.tookOver) say(`took over from ${c.tookOver.owner} (no sign of life since ${when(c.tookOver.seen)}); recorded as expired`);
    say(`claimed ${c.task || ''} for ${c.owner}: worktree ${c.worktree || '-'}, branch ${c.branch || '-'}, since ${when(c.since)}`);
  } else if (command === 'release') {
    const hasTarget = flags.has('worktree') || flags.has('branch') || flags.has('task');
    const r = board.release({ owner: flags.get('owner'), how: flags.get('how'), to: flags.get('to') || null, task: flags.get('task') || null,
      worktree: flags.get('worktree') || (hasTarget ? null : here.worktree), branch: flags.get('branch') || null });
    say(`released ${r.released.task || ''} (${r.released.how || r.released.releasedHow})${r.next ? `; now held by ${r.next.owner}` : ''}`);
  } else if (command === 'claims') {
    const open = board.openClaims();
    if (!open.length) say('no open claims');
    for (const o of orphanBoards(here.common)) say(`A board for ${o.name} (${o.file}) belongs to a repository that has moved or no longer exists (${o.common}; ${o.open} open claim(s)). If it is this repository's, adopt it: door.mjs adopt ${o.file}`);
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
