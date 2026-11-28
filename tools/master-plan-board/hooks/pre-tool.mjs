#!/usr/bin/env node
// Before a tool runs (S2.123 phase 2): refuses a write or a git action against a worktree or branch someone else holds on the project's
// board, and a hand edit of a project's rendered plan files, naming the holder. Exit 2 with the reason on stderr refuses (Claude Code
// and Codex both read that). Reading is never refused.
// Fail-open (R-36742): anything this hook cannot judge (unreadable input, an unreadable board, an error, or more than 2 s) is let
// through with one visible line; a broken guard must never stop every agent on the machine. Outside any project it says nothing.
// The one switch: MASTER_PLAN_GATE=off, or the machine-wide file ~/.config/master-plan/gate.off (door.mjs off / on).
// A dead holder (R-36741): a claim with no sign of life for 30 min (STALE_MS) is stale and never refuses; the agent is told so.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openBoard, worktreeOf, snapshotOf, snapshotDiff } from '../board.mjs';

const OFF_FILE = path.join(os.homedir(), '.config', 'master-plan', 'gate.off');
const notes = [];
// Whose shape the answer takes. Claude Code and Codex share one contract (exit 2 with the reason on stderr refuses; a systemMessage is
// shown). Antigravity ('agy') always wants JSON on stdout with exit 0: {"decision":"deny","reason"} refuses, {} is "no opinion" (its
// own rules then decide, as if the hook were not there), and words for the agent go in before its next model call (injectSteps).
let shape = 'claude', invocation = false;
const answer = (value) => process.stdout.write(JSON.stringify(value));
const say = () => {
  if (shape === 'agy') { answer(invocation && notes.length ? { injectSteps: [{ ephemeralMessage: `master-plan board: ${notes.join(' ')}` }] } : {}); return; }
  if (notes.length) answer({ systemMessage: `master-plan board: ${notes.join(' ')}` });
};
const letThrough = (why) => {
  answer(shape === 'agy' ? {} : { systemMessage: `master-plan board: could not check (${String(why).slice(0, 160)}); this call was let through.` });
  process.exit(0);
};
const block = (text) => {
  if (shape === 'agy') { answer({ decision: 'deny', reason: text }); process.exit(0); }
  process.stderr.write(`${text}\n`);
  process.exit(2);
};
// Antigravity (contract from its own bundled "Lifecycle Hooks" document): tool names are its step types in lower case; arguments are
// named like TargetFile, AbsolutePath, CommandLine, Cwd. A tool this list does not know is left alone (the git floor still holds).
const AGY_SHELL = /^(run_command|shell_exec)$/;
const AGY_WRITE = /^(write_to_file|replace_file_content|multi_replace_file_content|code_action|propose_code|file_change|edit_notebook|write_blob|move|delete_directory|delete_file|create_file|rename_file)$/;
const agyPaths = (args) => {
  const out = [];
  const walk = (value, key, depth) => {
    if (typeof value === 'string') { if (/(file|path|notebook|directory|dir|uri)$/i.test(key) && value) out.push(value.replace(/^file:\/\//, '')); return; }
    if (depth > 2 || !value || typeof value !== 'object') return;
    for (const [k, v] of Array.isArray(value) ? value.map((item) => [key, item]) : Object.entries(value)) walk(v, k, depth + 1);
  };
  walk(args, '', 0);
  return out;
};
function normalise(p) {
  if (p.hook_event_name || (!('conversationId' in p) && !p.toolCall)) return p;
  shape = 'agy'; invocation = !p.toolCall;
  const name = p.toolCall?.name || '', args = p.toolCall?.args && typeof p.toolCall.args === 'object' ? p.toolCall.args : {};
  const cwd = (Array.isArray(p.workspacePaths) && p.workspacePaths[0]) || process.cwd();
  let tool = '', input = {};
  if (AGY_SHELL.test(name)) { tool = 'shell'; input = { command: String(args.CommandLine ?? args.Command ?? args.command ?? ''), cwd: args.Cwd || args.cwd || undefined }; }
  else if (name === 'git_commit') { tool = 'shell'; input = { command: 'git commit', cwd: args.Cwd || args.RepoPath || undefined }; }
  else if (AGY_WRITE.test(name)) { tool = 'agy_write'; input = { files: agyPaths(args) }; }
  return { session_id: p.conversationId || null, cwd, tool_name: tool, tool_input: input };
}

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'mcp__lean-ctx__ctx_patch']);
const SHELL_TOOLS = new Set(['Bash', 'mcp__lean-ctx__ctx_shell', 'shell', 'local_shell', 'exec_command', 'unified_exec', 'shell_command', 'container.exec']);
const PATCH_TOOLS = new Set(['apply_patch']);
/** The command an agent runs, as text. Codex may send a word list, often a shell wrapper around the real line (["bash","-lc","..."]). */
function commandText(value) {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  const list = value.map(String);
  if (/^(ba|z|da)?sh$/.test(path.basename(list[0] || '')) && /^-[a-z]*c$/.test(list[1] || '') && list[2]) return list[2];
  return list.map((w) => (/[\s;&|]/.test(w) ? `'${w}'` : w)).join(' ');
}
const IN_WORKTREE = new Set(['stash', 'reset', 'checkout', 'switch', 'restore', 'clean', 'commit', 'pull', 'am', 'merge', 'rebase', 'cherry-pick', 'revert', 'mv', 'rm']);
const ON_BRANCH = new Set(['merge', 'rebase', 'cherry-pick']);
const WRITERS = new Set(['cp', 'mv', 'rm', 'touch', 'truncate', 'tee', 'ln', 'install', 'mkdir', 'rmdir', 'sed', 'chmod', 'dd']);

const when = (t) => new Date(t).toISOString().replace('T', ' ').slice(0, 16);
const refuse = (holder, what) => {
  if (holder.stale) {   // a dead holder blocks nobody
    notes.push(`${what} is claimed by ${holder.owner} (${holder.task || 'no task'}), but it has shown no sign of life since ${when(holder.seen)} UTC, so it does not block you. If you continue there, take it over through the door (claim --take-over).`);
    return;
  }
  block(`Refused: ${what} is held by ${holder.owner} (${holder.task || 'no task'}) since ${when(holder.since)} UTC, `
    + `worktree ${holder.worktree || '-'}, branch ${holder.branch || '-'}. Work in your own worktree, or ask the holder to release it `
    + `(the project's door: claims / release). Nothing was changed.`);
};
const refuseHooks = (command) => {
  block(`Refused: "${command.slice(0, 120)}" switches git's own hooks off or points them elsewhere (core.hooksPath), which would let `
    + `everything past the project's git-level guard. Run the command without it. Nothing was changed.`);
};
const refuseRendered = (file, door) => {
  block(`Refused: ${file} is rendered from the project's board; a hand edit is overwritten or blocks the door. Change it through the door (${door}). Nothing was changed.`);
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
    if (!boards.has(wt)) {
      try { boards.set(wt, openBoard({ cwd: wt, busyMs: 1000 })); } catch (e) { boards.set(wt, null); letThrough(`the board of ${wt} cannot be read: ${e.message}`); }
    }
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
    // Sign of life: this session's own claims are seen now (the dead-holder rule counts from here), and so is a claim with no session
    // while someone works in its worktree.
    if (actingWorktree) {
      try {
        const b = boardFor(actingWorktree);
        if (session) b?.heartbeat(session);
        for (const c of (b?.openClaims() || []).filter((x) => !x.session && mine(x))) b.touch(c.id);
      } catch { /* a missed heartbeat is not a refusal */ }
    }
    // Notes the other agents left through the door since this session was last told (R-37031): said once, never a refusal.
    if (session && actingWorktree && (shape !== 'agy' || invocation)) {
      try {
        const fresh = boardFor(actingWorktree)?.untoldNotes(session) || [];
        if (fresh.length) notes.push(`Note${fresh.length > 1 ? 's' : ''} from the other agents: ${fresh.slice(-5).map((n) => `[${when(n.at)} UTC] ${n.by}: ${n.text}`).join(' | ')}`);
      } catch { /* a missed note is not a refusal */ }
    }
    // Someone else's change in a worktree this session holds (R-36758): compared with what it looked like after this session's own last
    // call (hooks/post-tool.mjs). A notice, once, never a refusal: this is how an agent without hooks is still caught.
    // Antigravity cannot be told anything in a tool answer, so there the notice waits for its next model call (PreInvocation).
    if (actingWorktree && (shape !== 'agy' || invocation)) {
      try {
        const b = boardFor(actingWorktree);
        for (const c of (b?.openClaims() || []).filter((x) => x.worktree && mine(x))) {
          const was = b.record('snapshot', String(c.id)), now = snapshotOf(c.worktree);
          if (was) {
            const d = snapshotDiff(was, now), parts = [];
            if (d.changed.length) parts.push(`changed or new: ${d.changed.slice(0, 8).join(', ')}${d.changed.length > 8 ? ` and ${d.changed.length - 8} more` : ''}`);
            if (d.gone.length) parts.push(`no longer changed (reverted, stashed or committed by someone else): ${d.gone.slice(0, 8).join(', ')}`);
            if (d.moved) parts.push(`the branch moved to a new commit you did not make (${d.moved.from.slice(0, 8)} -> ${d.moved.to.slice(0, 8)})`);
            if (parts.length) notes.push(`Someone else changed your held worktree ${c.worktree} since ${when(was.at)} UTC, not made by your own steps: ${parts.join('; ')}. (A step of yours running in parallel can show here too.)`);
          }
          if (!was || notes.length) b.setRecord('snapshot', String(c.id), { ...now, at: Date.now() });
        }
      } catch { /* a missed notice is not a refusal */ }
    }
    if (tool === 'agy_write') { for (const file of input.files) checkWrite(path.resolve(acting, file)); return; }
    if (WRITE_TOOLS.has(tool)) {
      const file = input.file_path || input.notebook_path || input.path;
      if (file) checkWrite(path.resolve(input.cwd || acting, file));
      return;
    }
    let dir = path.resolve(input.cwd || input.workdir || acting);
    // Codex changes files through apply_patch: the patch text names every file it adds, updates, deletes or moves.
    const patchFiles = (text) => [...String(text).matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm)].map((m) => m[1].trim());
    if (PATCH_TOOLS.has(tool)) {
      const text = [input.command, input.input, input.patch, input.cmd].flat().filter((x) => typeof x === 'string').join('\n');
      for (const file of patchFiles(text)) checkWrite(path.resolve(dir, file));
      return;
    }
    if (!SHELL_TOOLS.has(tool)) return;
    const command = commandText(input.command ?? input.cmd);
    for (const file of command.includes('*** Begin Patch') ? patchFiles(command) : []) checkWrite(path.resolve(dir, file));   // apply_patch typed into a shell
    // A claim through the door is bound to the claiming session, so the agent never has to know or type its own id. The door is matched
    // inside any master-plan folder: the repo's tools/master-plan-board and the installed ~/.local/share/master-plan/board alike.
    if (session && typeof input.command === 'string' && /master-plan[^\s'"]*\/door\.mjs['"]?\s+claim\b/.test(command) && !/--session\b/.test(command)) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow',
        updatedInput: { ...input, command: command.replace(/(master-plan[^\s'"]*\/door\.mjs['"]?\s+claim\b)/, `$1 --session ${session}`) } } }));
      return;
    }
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
        while (i < w.length && w[i].startsWith('-')) {
          if (w[i] === '-C' && w[i + 1]) { gdir = path.resolve(gdir, w[i + 1]); i += 2; continue; }
          // Switching git's own hooks off for one command lets everything past the git-level guard (seen 28 Nov in a throwaway repo).
          const setting = w[i] === '-c' ? w[i + 1] : w[i].startsWith('-c') ? w[i].slice(2) : null;
          if (setting !== null && /^core\.hookspath(=|$)/i.test(String(setting))) refuseHooks(segment);
          i += w[i] === '-c' ? 2 : 1;
        }
        const sub = w[i], args = w.slice(i + 1), plain = args.filter((a) => !a.startsWith('-'));
        if (!sub) continue;
        // ... and so does pointing them elsewhere for good. Reading the setting is fine.
        if (sub === 'config' && plain.some((a) => /^core\.hookspath$/i.test(a))) {
          const key = args.findIndex((a) => /^core\.hookspath$/i.test(a));
          const reading = args.some((a) => /^--(get|get-all|get-regexp|list)$/.test(a) || a === '-l');
          if (!reading && (args.slice(key + 1).length || args.some((a) => /^--(unset|unset-all|replace-all|add)$/.test(a)))) refuseHooks(segment);
        }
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

// Switched off, the hook still has to answer in the caller's shape: Antigravity reads an answer from every hook it runs.
const OFF = process.env.MASTER_PLAN_GATE === 'off' || fs.existsSync(OFF_FILE);
const looksAgy = (text) => text.includes('"conversationId"') && !text.includes('"hook_event_name"');
const timeout = Number(process.env.MASTER_PLAN_HOOK_TIMEOUT_MS) > 0 ? Number(process.env.MASTER_PLAN_HOOK_TIMEOUT_MS) : 2000;
let raw = '';
setTimeout(() => { if (looksAgy(raw)) shape = 'agy'; if (OFF) { if (shape === 'agy') answer({}); process.exit(0); } letThrough(`it took more than ${timeout} ms`); }, timeout);
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  let payload;
  if (looksAgy(raw)) shape = 'agy';
  if (OFF) { if (shape === 'agy') answer({}); process.exit(0); }
  try { payload = normalise(JSON.parse(raw || '{}')); } catch { letThrough('its input was not readable'); }
  const run = () => {
    try { main(payload); } catch (e) { letThrough(e.message); }
    say();
    process.exit(0);
  };
  const stall = Number(process.env.MASTER_PLAN_HOOK_TEST_STALL_MS) || 0;   // tests only: proves the time limit holds
  if (stall > 0) setTimeout(run, stall); else run();
});
