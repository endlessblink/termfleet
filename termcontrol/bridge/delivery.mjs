import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { scanDeliveryReceipt, freshDeliveryReceipt } from './delivery-reconciliation.mjs';

/**
 * Delivery receipts (TF-102 part 4). A message "sent" to a terminal used to count as
 * delivered when its text flashed on screen or the scrollback grew. Idle Codex terminals
 * then held the message in their input box (or sat on a startup prompt) and the bot
 * believed the work was handed over (politic-fighter bot, 2026-10-22).
 *
 * Now a message is received only when its delivery mark ("[delivery D-…]") is in the agent's own
 * conversation record as input it read. A turn that started, typed keys or a mark anywhere else in
 * a record prove nothing: the message stays typed, and its entry (deliveries.mjs) decides. Codex's "Hooks need review" startup prompt is answered
 * when every hook waiting for review is TermFleet's (or Noam's own) hook, or is saved in the
 * history of a project Noam already trusts (his rule of 12 Nov 2026); any other hook is reported
 * to the sender instead of being trusted.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Is the delivery mark in the last few MB of the agent's conversation record? */
export function transcriptHas(file, token, { bytes = 4 * 1024 * 1024 } = {}) {
  if (!file || !token) return false;
  try {
    const size = fs.statSync(file).size;
    const start = Math.max(0, size - bytes);
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(size - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      return buf.toString('utf8').includes(token);
    } finally { fs.closeSync(fd); }
  } catch { return false; }
}

/**
 * Conversation records changed since the send that hold the mark. A Codex terminal whose hooks
 * never ran has no record mapped to it, so a message steered into its working turn read as "not
 * delivered" although its rollout had it 5 s later (politic bot 2026-10-23). The mark is random
 * and went to one terminal only, so finding it in any fresh record proves that terminal got it.
 */
export function freshRecordsHave(token, since, { home = os.homedir(), cwd = null, now = Date.now() } = {}) {
  if (!token) return false;
  const dirs = [];
  for (const back of [0, 1]) {
    const d = new Date(now - back * 86400_000);
    dirs.push(path.join(home, '.codex', 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')));
  }
  if (cwd) dirs.push(path.join(home, '.claude', 'projects', path.resolve(cwd).replace(/[^a-zA-Z0-9]/g, '-')));
  for (const dir of new Set(dirs)) {
    let names = [];
    try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl')); } catch { continue; }
    for (const n of names) {
      const file = path.join(dir, n);
      try { if (fs.statSync(file).mtimeMs < since - 2000) continue; } catch { continue; }
      if (transcriptHas(file, token, { bytes: 2 * 1024 * 1024 })) return true;
    }
  }
  return false;
}

/** Codex's startup hook review on screen, with the number of its "Trust all and continue" choice. */
export function codexTrustPrompt(screen) {
  const s = String(screen || '');
  if (!/hooks? (?:needs?|need) review|Hooks need review/i.test(s)) return null;
  const pick = /(?:^|\n)\s*(?:[›>❯]\s*)?(\d)[.)]\s*Trust all and continue/i.exec(s);
  const skip = /(?:^|\n)\s*(?:[›>❯]\s*)?(\d)[.)]\s*Continue without trusting/i.exec(s);
  return { trustOption: pick ? pick[1] : null, skipOption: skip ? skip[1] : null };
}

/**
 * Codex's folder-trust question ("Trust this folder? … › 1. Trust and continue / 2. …"), with the
 * number of its trust choice; the menu must be drawn, not only talked about (seen 2026-10-26).
 * TF-231 (6 Dec 2026): it is recognised by the question and its drawn trust choice only. The other
 * choice was "Quit" and is now "Back to Agent Command Center"; its wording never decides recognition.
 */
export function codexFolderTrustPrompt(screen) {
  const s = String(screen || '');
  if (!/Trust this folder\?/i.test(s)) return null;
  const pick = /(?:^|\n)\s*(?:[›>❯]\s*)?(\d)[.)]\s*Trust and continue\s*(?:\n|$)/i.exec(s);
  if (!pick) return null;
  const other = [...s.matchAll(/(?:^|\n)\s*(?:[›>❯]\s*)?(\d)[.)]\s*\S[^\n]*/g)].map((m) => m[1]).find((key) => key !== pick[1]);
  return { yesOption: pick[1], noOption: other || null };
}

const snake = (ev) => ev.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();

/** Hooks in Codex's hook files that have no trust record yet (what the review prompt lists). */
export function pendingCodexHooks({ home = os.homedir(), cwd = process.cwd() } = {}) {
  let config = '';
  try { config = fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8'); } catch { config = ''; }
  const pending = [];
  for (const file of new Set([path.join(home, '.codex', 'hooks.json'), path.join(cwd, '.codex', 'hooks.json')])) {
    let data;
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    const hooks = data?.hooks || data || {};
    for (const [event, groups] of Object.entries(hooks)) {
      if (!Array.isArray(groups)) continue;
      groups.forEach((g, gi) => (g?.hooks || []).forEach((h, hi) => {
        const key = `${file}:${snake(event)}:${gi}:${hi}`;
        if (!config.includes(`[hooks.state."${key}"]`)) pending.push({ key, file, event, command: String(h?.command || '') });
      }));
    }
  }
  return pending;
}

/** A hook TermFleet installed (or Noam's own in ~/.claude/hooks), never a project's unknown hook. */
export function ownHook(command, { home = os.homedir(), root = repoRoot } = {}) {
  const c = String(command || '');
  return [root, path.join(home, '.local', 'share', 'termfleet'), path.join(home, '.claude', 'hooks')].some((p) => c.includes(`${p}/`));
}

/** Is this file saved in its project's history, with no unsaved edit on top? */
function savedInHistory(file) {
  const run = (...args) => execFileSync('git', ['-C', path.dirname(file), ...args], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    run('ls-files', '--error-unmatch', '--', file);
    return run('status', '--porcelain', '--', file).trim() === '';
  } catch { return false; }
}

/**
 * A hook that is saved in a project's own history, in a folder where Noam already trusts his
 * projects. Noam 12 Nov 2026 (R-27298), after 13 of 15 agent terminals sat on Codex's hook review
 * for two days: hooks his agents saved in a project run without asking him; a hook that is not
 * saved, or sits outside such a project, still waits for him. Only the project's own
 * .codex/hooks.json counts, never the one in his home folder.
 */
export function savedProjectHook(hook, { roots = [], saved = savedInHistory, home = os.homedir() } = {}) {
  const file = hook?.file ? path.resolve(String(hook.file)) : null;
  if (!file || path.basename(file) !== 'hooks.json' || path.basename(path.dirname(file)) !== '.codex') return false;
  const project = path.dirname(path.dirname(file));
  if (project === path.resolve(home)) return false;
  if (!roots.some((r) => project === r || project.startsWith(`${r}/`))) return false;
  return saved(file) === true;
}

const isFile = (file) => { try { return fs.statSync(file).isFile(); } catch { return false; } };

/**
 * A hook that runs a script saved in the history of a project Noam already trusts, whichever hooks
 * file names it. The first real start after the rule above (12 Nov 2026) was still refused:
 * TermFleet's own status hook is named in his home folder's hooks file and lives in the TermFleet
 * project, which the installed copy does not count as its own folder. Every file the command names
 * must be saved with no edit on top; a command that names no existing file is never checked this way.
 */
export function savedScriptHook(hook, { roots = [], saved = savedInHistory, exists = isFile } = {}) {
  const named = [...String(hook?.command || '').matchAll(/"(\/[^"]+)"|'(\/[^']+)'|(?:^|[\s=])(\/[^\s"']+)/g)]
    .map((m) => path.resolve(m[1] || m[2] || m[3])).filter((file) => exists(file));
  if (!named.length) return false;
  return named.every((file) => roots.some((r) => file.startsWith(`${r}/`)) && saved(file) === true);
}

/**
 * What to do about a trust prompt on screen: { press } to answer it, { error } to report, or
 * null when there is none.
 */
export function trustDecision(screen, { pending, home, root, cwd = null, folderRoots, saved } = {}) {
  const folder = claudeFolderTrustPrompt(screen);
  if (folder) return folderTrustDecision(folder, { cwd, roots: folderRoots ?? trustedFolderRoots({ home }) });
  const codexFolder = codexFolderTrustPrompt(screen);
  if (codexFolder) return folderTrustDecision(codexFolder, { cwd, roots: folderRoots ?? trustedFolderRoots({ home }), agent: 'Codex' });
  const prompt = codexTrustPrompt(screen);
  if (!prompt) return null;
  const waiting = pending ?? pendingCodexHooks({ home, cwd: cwd || process.cwd() });
  const roots = folderRoots ?? trustedFolderRoots({ home });
  const savedOnes = waiting.filter((h) => !ownHook(h.command, { home, root }) && (savedProjectHook(h, { roots, saved, home }) || savedScriptHook(h, { roots, saved })));
  const foreign = waiting.filter((h) => !ownHook(h.command, { home, root }) && !savedOnes.includes(h));
  if (foreign.length) return { error: `The new Codex terminal is waiting for Noam to review ${foreign.length} unknown hook${foreign.length === 1 ? '' : 's'} (${foreign.map((h) => h.command.slice(0, 80)).join('; ')}). It will not start until he does; tell him in one plain sentence.` };
  if (!prompt.trustOption) return { error: 'The new Codex terminal shows its hook review, but its "Trust all and continue" choice is not on screen; it will not start until someone answers it.' };
  return { press: prompt.trustOption, note: savedOnes.length
    ? `Answered Codex's hook review with "Trust all and continue": ${savedOnes.length} waiting hook${savedOnes.length === 1 ? ' is' : 's are'} saved in the history of a project he trusts (${savedOnes.map((h) => h.command.slice(0, 80)).join('; ')}); the rest are TermFleet's own.`
    : 'Answered Codex\'s hook review with "Trust all and continue" (only TermFleet\'s own hooks were waiting).' };
}

/**
 * Claude Code's folder-trust question ("Do you trust the files in this folder?" / "Is this a
 * project you created or one you trust?"), with the number of its Yes choice. politic bot
 * 2026-10-23: a helper sat on it, a later message typed into it chose "No, exit", the agent
 * quit to a shell and the task was lost.
 */
export function claudeFolderTrustPrompt(screen) {
  const s = String(screen || '');
  if (!/trust the files in this folder|project you created or one you trust|Do you trust this folder|trust this folder\?/i.test(s)) return null;
  // The menu itself must be drawn: the words alone also appear in messages that talk about this
  // question (2026-10-26: a message about it made a busy agent read as stuck on it).
  const lines = s.split('\n');
  const noAt = lines.findLastIndex((l) => /^\s*(?:[›>❯]\s*)?(?:\d[.)]\s*)?No,? exit\s*$/i.test(l));
  if (noAt < 0) return null;
  const yes = /(?:^|\n)\s*(?:[›>❯]\s*)?(\d)[.)]\s*Yes,? (?:proceed|I trust this folder|trust)/i.exec(s);
  const no = /(?:^|\n)\s*(?:[›>❯]\s*)?(\d)[.)]\s*No,? exit/i.exec(s);
  if (yes) return { yesOption: yes[1], noOption: no ? no[1] : null };
  // Claude Code 2.x draws it without numbers ("❯ No, exit" / "Yes, I trust this folder"): Yes is
  // reached with Down presses from the line the ❯ marks (proven on a fresh folder 2026-10-26).
  // Menu rows only: the raw screen can carry an empty line after each drawn row.
  const block = lines.slice(Math.max(0, noAt - 6), noAt + 7).filter((l) => /^\s*(?:[›>❯]\s*)?(?:\d[.)]\s*)?(?:Yes|No)\b/i.test(l));
  const yesAt = block.findIndex((l) => /^\s*(?:[›>❯]\s*)?Yes,? (?:proceed|I trust this folder|trust)/i.test(l));
  const cursorAt = block.findIndex((l) => /^\s*[›>❯]/.test(l));
  if (yesAt < 0 || cursorAt < 0) return { yesOption: null, noOption: null };
  const steps = yesAt - cursorAt;
  return { yesOption: null, noOption: null, yesKeys: steps >= 0 ? '\u001b[B'.repeat(steps) : '\u001b[A'.repeat(-steps) };
}

/**
 * Parent folders where Noam has already trusted at least three project folders himself (Claude
 * keeps his answers in ~/.claude.json). A new helper folder inside one of them is his usual kind
 * of folder; anything else stays his decision. "/" and his home folder never count as a parent.
 */
export function trustedFolderRoots({ home = os.homedir(), config = null, min = 3 } = {}) {
  let data = config;
  if (!data) { try { data = JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8')); } catch { data = {}; } }
  const trusted = Object.entries(data?.projects || {}).filter(([, v]) => v?.hasTrustDialogAccepted).map(([k]) => path.resolve(k));
  const counts = new Map();
  for (const t of trusted) {
    // Only the folder a trusted project sits in, and the one above that: a whole drive never counts.
    for (let d = path.dirname(t), up = 0; d !== path.dirname(d) && up < 2; d = path.dirname(d), up++) {
      if (d === home || d.split('/').filter(Boolean).length < 3) break;
      counts.set(d, (counts.get(d) || 0) + 1);
    }
  }
  const extra = String(process.env.TERMFLEET_TRUST_ROOTS || '').split(':').filter(Boolean).map((p) => path.resolve(p));
  return [...new Set([...[...counts].filter(([, n]) => n >= min).map(([d]) => d), ...extra])];
}

export function folderTrustDecision(prompt, { cwd, roots, agent = 'Claude' }) {
  const where = cwd ? path.resolve(cwd) : null;
  const inside = where && roots.some((r) => where === r || where.startsWith(`${r}/`));
  if (!inside) return { error: `The new ${agent} terminal is asking whether to trust its folder${where ? ` (${where})` : ''}, which is not inside a folder Noam already trusts projects in. It will not start until he answers; ask him in one plain sentence. Do not send that terminal anything meanwhile: typing into the question can choose to quit.` };
  if (!prompt.yesOption && prompt.yesKeys == null) return { error: `The new ${agent} terminal is asking whether to trust its folder, but its Yes choice is not on screen; it will not start until someone answers it.` };
  return { press: prompt.yesOption || prompt.yesKeys, note: `Answered ${agent}'s folder-trust question with Yes: ${where} is inside ${roots.find((r) => where === r || where.startsWith(`${r}/`))}, where Noam already trusts his projects.` };
}

/**
 * Wait until the agent has actually received a message.
 * deps: panes() → fresh pane list; screen(id) → screen text; transcript(pane) → record path;
 * write(id, data) → keys into the terminal.
 */
export async function confirmReceipt(pane, { token, wasBusy = false, since = Date.now() - 60_000, timeoutMs = 25000, pollMs = 1500, deps }) {
  const { panes, screen, transcript, write, pending, fresh = freshDeliveryReceipt } = deps;
  const delivery = /D-[0-9a-f]{8}/.exec(String(token))?.[0] || null;
  const deadline = Date.now() + timeoutMs;
  const notes = [];
  let answered = 0, turn = false;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollMs));
    const now = (await panes()).find((p) => p.id === pane.id) || pane, provider = now.provider || pane.provider;
    const file = transcript(now);
    const proof = file ? scanDeliveryReceipt({ file, provider, sessionId: now.sessionId || pane.sessionId, delivery, since, now: Date.now(), bytes: 4 * 1024 * 1024 })
      : fresh({ provider, delivery, since, now: Date.now(), cwd: now.cwd || null });
    if (proof) return { received: true, how: file ? 'transcript' : 'record', sessionId: proof.session_id || null, notes };
    if (!wasBusy && now.turn === 'working') turn = true;
    const shown = await screen(pane.id);
    const trust = trustDecision(shown, { pending: pending ? pending(now) : undefined, cwd: now.cwd || null, folderRoots: deps.folderRoots });
    if (trust?.error) return { received: false, reason: 'trust-prompt', message: trust.error, notes };
    if (typeof trust?.press === 'string' && answered < 2) {
      if (trust.press) await write(pane.id, trust.press);
      await new Promise((r) => setTimeout(r, 200));
      await write(pane.id, '\r');
      answered += 1;
      notes.push(trust.note);
    }
  }
  if (wasBusy) return { received: false, queued: true, reason: 'busy', message: 'It is in the middle of a turn: the message is typed in but it has not read it yet.', notes };
  if (turn) return { received: false, queued: true, reason: 'turn-unproven', message: 'It started a turn, but its own record does not show this message yet, so it is not confirmed that it read it.', notes };
  return { received: false, reason: 'not-received', message: 'The terminal did not receive the message: it is not in its conversation and no turn started. It may be stuck on a prompt or its input box; look with termfleet-team read, then send again.', notes };
}

/** A new terminal has really started its task: a turn began, or its first message is recorded. */
export async function confirmStarted(paneId, { token = null, timeoutMs = 90000, pollMs = 2000, deps }) {
  const { panes, screen, transcript, write, pending, fresh = freshRecordsHave } = deps;
  const deadline = Date.now() + timeoutMs;
  const sentAt = Date.now();
  const notes = [];
  let answered = 0;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollMs));
    const pane = (await panes()).find((p) => p.id === paneId);
    if (!pane) continue;
    if (pane.turn === 'working' || (token && (transcriptHas(transcript(pane), token) || fresh(token, sentAt, { cwd: pane.cwd || null })))) return { started: true, notes };
    const shown = await screen(paneId);
    const trust = trustDecision(shown, { pending: pending ? pending(pane) : undefined, cwd: pane.cwd || null, folderRoots: deps.folderRoots });
    if (trust?.error) return { started: false, reason: 'trust-prompt', message: trust.error, notes };
    if (typeof trust?.press === 'string' && answered < 2) {
      if (trust.press) await write(paneId, trust.press);
      await new Promise((r) => setTimeout(r, 200));
      await write(paneId, '\r');
      answered += 1;
      notes.push(trust.note);
    }
  }
  return { started: false, reason: 'not-started', message: 'The new terminal has not started its task: nothing is in its conversation yet. Look at it with termfleet-team read.', notes };
}
