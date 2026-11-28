#!/usr/bin/env node
// Before a tool runs (S2.123 phase 2): refuses a write or a git action against a worktree or branch someone else holds on the project's
// board, and a hand edit of a project's rendered plan files, naming the holder. Exit 2 with the reason on stderr refuses (Claude Code
// and Codex both read that). Anything this hook cannot judge (no project, no board, unreadable input) is let through: a broken guard
// must never stop every agent on the machine. Reading is never refused.
import fs from 'node:fs';
import path from 'node:path';
import { openBoard, worktreeOf } from '../board.mjs';

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'mcp__lean-ctx__ctx_patch']);
const SHELL_TOOLS = new Set(['Bash', 'mcp__lean-ctx__ctx_shell', 'shell', 'local_shell', 'exec_command']);
const IN_WORKTREE = new Set(['stash', 'reset', 'checkout', 'switch', 'restore', 'clean', 'commit', 'pull', 'am', 'merge', 'rebase', 'cherry-pick', 'revert', 'mv', 'rm']);
const ON_BRANCH = new Set(['merge', 'rebase', 'cherry-pick']);
const WRITERS = new Set(['cp', 'mv', 'rm', 'touch', 'truncate', 'tee', 'ln', 'install', 'mkdir', 'rmdir', 'sed', 'chmod', 'dd']);

const when = (t) => new Date(t).toISOString().replace('T', ' ').slice(0, 16);
const refuse = (holder, what) => {
  process.stderr.write(`Refused: ${what} is held by ${holder.owner} (${holder.task || 'no task'}) since ${when(holder.since)} UTC, `
    + `worktree ${holder.worktree || '-'}, branch ${holder.branch || '-'}. Work in your own worktree, or ask the holder to release it `
    + `(the project's door: claims / release). Nothing was changed.\n`);
  process.exit(2);
};
const refuseRendered = (file, door) => {
  process.stderr.write(`Refused: ${file} is rendered from the project's board; a hand edit is overwritten or blocks the door. Change it through the door (${door}). Nothing was changed.\n`);
  process.exit(2);
};

/** Shell words of one command segment, quotes respected (enough for the commands agents type). */
function words(text) {
  const out = []; let cur = '', quote = null, any = false;
  for (const ch of text) {
    if (quote) { if (ch === quote) quote = null; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { quote = ch; any = true; continue; }
    if (/\s/.test(ch)) { if (cur || any) out.push(cur); cur = ''; any = false; continue; }
    cur += ch;
  }
  if (cur || any) out.push(cur);
  return out;
}
const segments = (command) => String(command).split(/&&|\|\||;|\n|\|/).map((s) => s.trim()).filter(Boolean);

function main(payload) {
  const tool = payload.tool_name || '', input = payload.tool_input || {};
  const acting = path.resolve(payload.worktree || payload.cwd || process.cwd());
  const actingWorktree = worktreeOf(acting);
  const session = payload.session_id || null;
  const boards = new Map();
  const boardFor = (dir) => {
    const wt = worktreeOf(dir);
    if (!wt) return null;
    if (!boards.has(wt)) { try { boards.set(wt, openBoard({ cwd: wt })); } catch { boards.set(wt, null); } }
    return boards.get(wt);
  };
  // A claim bound to a session belongs to that session only, wherever it works; standing in the worktree does not make another agent its
  // holder (one at a time, R-36715). A claim with no session (an agent with no hooks claimed it) belongs to whoever works in it.
  const mine = (holder) => (holder.session ? holder.session === session : Boolean(holder.worktree) && holder.worktree === actingWorktree);
  const config = (wt) => { try { return JSON.parse(fs.readFileSync(path.join(wt, '.master-plan.json'), 'utf8')); } catch { return null; } };
  const checkWrite = (file, what = file) => {
    const wt = worktreeOf(file);
    if (!wt) return;
    const cfg = config(wt);
    if (cfg?.door && (cfg.rendered || ['MASTER_PLAN.md']).includes(path.relative(wt, path.resolve(file)))) refuseRendered(path.relative(wt, file), cfg.door);
    const holder = boardFor(wt)?.holderOf({ path: file });
    if (holder && !mine(holder)) refuse(holder, `the worktree of ${what}`);
  };
  try {
    if (WRITE_TOOLS.has(tool)) {
      const file = input.file_path || input.notebook_path || input.path;
      if (file) checkWrite(path.resolve(input.cwd || acting, file));
      return;
    }
    if (!SHELL_TOOLS.has(tool)) return;
    const command = input.command || (Array.isArray(input.cmd) ? input.cmd.join(' ') : input.cmd) || '';
    // A claim through the door is bound to the claiming session, so the agent never has to know or type its own id.
    if (session && typeof input.command === 'string' && /master-plan-board\/door\.mjs['"]?\s+claim\b/.test(command) && !/--session\b/.test(command)) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow',
        updatedInput: { ...input, command: command.replace(/(master-plan-board\/door\.mjs['"]?\s+claim\b)/, `$1 --session ${session}`) } } }));
      return;
    }
    let dir = path.resolve(input.cwd || input.workdir || acting);
    for (const segment of segments(command)) {
      const w = words(segment);
      if (!w.length) continue;
      if (w[0] === 'cd' && w[1]) { dir = path.resolve(dir, w[1]); continue; }
      // Redirections write their target.
      for (let i = 0; i < w.length; i++) {
        const m = /^(\d?)(>>?)(.*)$/.exec(w[i]);
        if (!m) continue;
        const target = m[3] || w[i + 1];
        if (target && target !== '/dev/null' && !target.startsWith('&')) checkWrite(path.resolve(dir, target));
      }
      if (w[0] === 'git') {
        let gdir = dir, i = 1;
        while (i < w.length && w[i].startsWith('-')) { if (w[i] === '-C' && w[i + 1]) { gdir = path.resolve(gdir, w[i + 1]); i += 2; } else i += 1; }
        const sub = w[i], args = w.slice(i + 1), plain = args.filter((a) => !a.startsWith('-'));
        if (!sub) continue;
        const board = boardFor(gdir);
        if (!board) continue;
        const readOnly = (sub === 'stash' && ['list', 'show'].includes(plain[0])) || (sub === 'checkout' && !args.includes('--') && plain.length === 1 && !plain[0].includes('/') && false);
        if (IN_WORKTREE.has(sub) && !readOnly) {
          const holder = board.holderOf({ path: gdir });
          if (holder && !mine(holder)) refuse(holder, `git ${sub} in ${worktreeOf(gdir)}`);
        }
        if (ON_BRANCH.has(sub)) for (const name of plain) {
          const holder = board.holderOf({ branch: name });
          if (holder && !mine(holder)) refuse(holder, `git ${sub} ${name}`);
        }
        if (sub === 'branch' && args.some((a) => /^-(d|D|m|M|f)$/.test(a) || a === '--delete' || a === '--move' || a === '--force')) for (const name of plain) {
          const holder = board.holderOf({ branch: name });
          if (holder && !mine(holder)) refuse(holder, `git branch ${args.join(' ')}`);
        }
        if (sub === 'worktree' && ['remove', 'move', 'lock', 'unlock'].includes(plain[0])) {
          const target = plain[1] && path.resolve(gdir, plain[1]);
          const holder = target && board.holderOf({ path: target });
          if (holder && !mine(holder)) refuse(holder, `git worktree ${plain[0]} ${plain[1]}`);
        }
        continue;
      }
      // Plain file writers: every path argument inside someone else's worktree is a write there.
      const name = path.basename(w[0]);
      if (!WRITERS.has(name) || (name === 'sed' && !w.some((a) => a === '-i' || a.startsWith('-i')))) continue;
      for (const arg of w.slice(1)) if (!arg.startsWith('-') && arg.includes('/')) checkWrite(path.resolve(dir, arg));
    }
  } finally { for (const b of boards.values()) b?.close(); }
}

let raw = '';
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  let payload;
  try { payload = JSON.parse(raw || '{}'); } catch { process.exit(0); }
  try { main(payload); } catch { /* cannot judge: let it through */ }
  process.exit(0);
});
