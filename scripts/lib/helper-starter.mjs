// One ownership receipt per termfleet-child request. Intake records remain execution
// evidence; these receipts alone attribute new starts. Local same-UID attribution,
// not an adversarial security boundary against arbitrary writes/ptrace by that user.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { liveness } from '../../termcontrol/bridge/liveness.mjs';

export const starterDirectory = () => path.join(os.userInfo().homedir, '.local/share/terminal-workspace/child-requests/starters');
const idOk = id => typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/.test(id);
const statIdentity = (root, pid) => {
  const raw = fs.readFileSync(path.join(root, String(pid), 'stat'), 'utf8');
  const fields = raw.slice(raw.lastIndexOf(')') + 2).trim().split(/\s+/);
  if (!/^\d+$/.test(fields[19]) || !/^\d+$/.test(fields[1]) || ['Z', 'X', 'x'].includes(fields[0])) throw Error('Process identity unavailable');
  return { pid, ppid: Number(fields[1]), startTicks: fields[19] };
};

/** No environment session/pane value grants process ownership. Test roots are explicit
 * function arguments, never a CLI flag or environment override. */
export function observeStarter(caller = {}, { procRoot = '/proc', selfPid = process.pid } = {}) {
  if (caller.kind === 'bot' && caller.botId && caller.generationId && caller.callerReceiptRef)
    return { kind: 'bot', botId: caller.botId, generationId: caller.generationId };
  try {
    const bootId = fs.readFileSync(path.join(procRoot, 'sys/kernel/random/boot_id'), 'utf8').trim();
    if (!bootId) throw Error('Boot identity unavailable');
    const observed = [];
    for (let pid = selfPid, depth = 0; pid > 1 && depth < 64; depth++) {
      const state = statIdentity(procRoot, pid); observed.push(state);
      const exe = fs.readlinkSync(path.join(procRoot, String(pid), 'exe'));
      const name = path.basename(exe);
      const provider = /^(claude|claude\.exe)$/.test(name) || /\/claude\/versions\/[\d.]+$/.test(exe) ? 'claude'
        : name === 'codex' ? 'codex' : name === 'opencode' ? 'opencode' : null;
      if (provider) {
        const args = fs.readFileSync(path.join(procRoot, String(pid), 'cmdline'), 'utf8').split('\0');
        if (args.some(a => ['app-server', 'serve', 'web'].includes(a))) return { kind: 'unverified', reason: 'Shared provider process does not identify its calling conversation.' };
        for (const before of observed) {
          const after = statIdentity(procRoot, before.pid);
          if (after.ppid !== before.ppid || after.startTicks !== before.startTicks) throw Error('Process ancestry changed');
        }
        return { kind: 'session', provider, pid, startTicks: state.startTicks, bootId,
          ...(caller.paneId ? { paneId: caller.paneId } : {}) };
      }
      pid = state.ppid;
    }
  } catch { /* Missing identity never falls back to a supplied session id. */ }
  return { kind: 'unverified', reason: 'No distinct live provider process could be observed.' };
}

export function sameStarter(a, b) {
  if (a?.kind === 'bot' && b?.kind === 'bot') return Boolean(a.botId && a.generationId && a.botId === b.botId && a.generationId === b.generationId);
  return a?.kind === 'session' && b?.kind === 'session' && Number.isSafeInteger(a.pid) && a.pid > 1 && Boolean(a.startTicks && a.bootId)
    && ['provider', 'pid', 'startTicks', 'bootId'].every(k => a[k] === b[k]);
}
export function verifiedStarterPane(panes, starter, now = Date.now()) {
  if (starter?.kind !== 'session') return null;
  const matches = panes.filter(p => p.providerPresence?.state === 'running' && p.providerPresence.pid === starter.pid
    && p.providerPresence.startTime === starter.startTicks && p.provider === starter.provider
    && now - p.providerPresence.observedAt >= 0 && now - p.providerPresence.observedAt < 5000);
  return matches.length === 1 ? matches[0].id : null;
}
export async function observeChildRun(paneId, expectedRunId, observe = liveness) {
  if (typeof expectedRunId !== 'string' || !expectedRunId) return null;
  try {
    const inventory = await observe(), life = inventory.byId.get(paneId);
    return inventory.reachable && life?.runtimeRunId === expectedRunId && life.alive === true ? expectedRunId : null;
  } catch { return null; }
}

function read(file) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const s = fs.fstatSync(fd);
    if (!s.isFile() || s.nlink !== 1 || s.uid !== process.getuid() || s.size > 32768 || (s.mode & 0o022)) throw Error('Invalid starter receipt');
    return JSON.parse(fs.readFileSync(fd, 'utf8'));
  } finally { fs.closeSync(fd); }
}
function write(file, row, exclusive = false) {
  const target = exclusive ? file : `${file}.${randomUUID()}.tmp`;
  const fd = fs.openSync(target, 'wx', 0o600);
  try { fs.writeFileSync(fd, JSON.stringify(row)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  if (!exclusive) fs.renameSync(target, file);
  const parent = fs.openSync(path.dirname(file), 'r');
  try { fs.fsyncSync(parent); } finally { fs.closeSync(parent); }
}
export function recordStarter(request, starter, { directory = starterDirectory() } = {}) {
  if (!idOk(request.requestId) || !path.isAbsolute(request.cwd) || !starter?.kind) throw Error('Invalid starter record');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const row = { version: 1, requestId: request.requestId, starter, state: 'pending', cwd: request.cwd,
    provider: request.provider, ...(request.model ? { model: request.model, effort: request.effort, modelChoiceConfirmed: false } : {}), at: request.createdAt, task: String(request.title || 'helper').slice(0, 200) };
  write(path.join(directory, `${request.requestId}.json`), row, true);
  return row;
}
export function publishStartedRequest(request, starter, requestDirectory, options = {}) {
  recordStarter(request, starter, options);
  const file = path.join(requestDirectory, `${request.requestId}.request.json`);
  const temporary = `${file}.${randomUUID()}.tmp`;
  write(temporary, { ...request, starterRef: request.requestId }, true);
  fs.renameSync(temporary, file);
  const fd = fs.openSync(requestDirectory, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
export function settleStarter(requestId, result, { directory = starterDirectory(), runtimeRunId = null } = {}) {
  if (!idOk(requestId)) throw Error('Invalid starter id');
  const file = path.join(directory, `${requestId}.json`), row = read(file);
  if (row.requestId !== requestId || result.requestId !== requestId) throw Error('Starter request mismatch');
  if (result.ok === true && (typeof result.childPaneId !== 'string' || !result.childPaneId.startsWith('terminal-'))) throw Error('Launch did not identify its helper');
  if (row.state !== 'pending') {
    if (row.state === 'started' && result.ok === true && row.paneId === result.childPaneId && row.runtimeRunId === runtimeRunId) return row;
    if (row.state === 'failed' && result.ok !== true) return row;
    throw Error('Starter record is already settled differently');
  }
  const next = { ...row, state: result.ok === true ? 'started' : 'failed', ...(result.ok === true ? {
    paneId: result.childPaneId, runtimeRunId, ...(row.model ? { modelChoiceConfirmed: result.model === row.model && result.effort === row.effort } : {}), acknowledgement: { requestId, ok: true, childPaneId: result.childPaneId },
  } : {}) };
  write(file, next); return next;
}
export function readStarters({ directory = starterDirectory(), intakeDirectory = path.dirname(directory) } = {}) {
  if (!fs.existsSync(directory)) return [];
  const files = fs.readdirSync(directory).filter(f => /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}\.json$/.test(f));
  if (files.length > 10000) throw Error('Starter receipt limit exceeded');
  return files.map(file => {
    let row = read(path.join(directory, file));
    if (file !== `${row.requestId}.json` || row.version !== 1) throw Error('Starter receipt mismatch');
    // If the CLI died after publication, an exact native intake can supply the
    // execution binding. Never infer a child from its cwd/title or a transient reply.
    if (row.state === 'pending') {
      try {
        const intake = read(path.join(intakeDirectory, `${row.requestId}.intake.json`));
        if (['started', 'attached'].includes(intake.state) && intake.requestId === row.requestId
          && intake.request?.cwd === row.cwd && intake.request?.provider === row.provider
          && intake.request?.createdAt === row.at && intake.childPaneId?.startsWith('terminal-'))
          row = settleStarter(row.requestId, { requestId: row.requestId, ok: true, childPaneId: intake.childPaneId }, { directory, runtimeRunId: intake.runtimeRunId || null });
      } catch { /* pending without exact execution evidence grants no close */ }
    }
    if (row.state === 'started') {
      try {
        const intake = read(path.join(intakeDirectory, `${row.requestId}.intake.json`));
        if (['started', 'attached'].includes(intake.state) && intake.requestId === row.requestId && intake.childPaneId === row.paneId
          && intake.request?.cwd === row.cwd && intake.request?.provider === row.provider && intake.request?.createdAt === row.at) {
          if (row.runtimeRunId && intake.runtimeRunId && row.runtimeRunId !== intake.runtimeRunId) throw Error('Execution identity changed');
          if (!row.runtimeRunId && typeof intake.runtimeRunId === 'string' && intake.runtimeRunId) { row = { ...row, runtimeRunId: intake.runtimeRunId }; write(path.join(directory, file), row); }
          if (intake.helperBoardClaimStatus !== 'claimed' || !idOk(intake.helperBoardSession)) return row;
          if (row.boardSession && row.boardSession !== intake.helperBoardSession) throw Error('Board identity changed');
          if (!row.boardSession) { row = { ...row, boardSession: intake.helperBoardSession }; write(path.join(directory, file), row); }
        }
      } catch (error) { if (['Board identity changed', 'Execution identity changed'].includes(error.message)) throw error; }
    }
    return row;
  });
}
export function recordedChildren(panes, starter, records) {
  // The acknowledged pane is the ownership unit. Older launchers do not report
  // a runtime ID; when present it adds a replacement check, not an admission gate.
  return records.filter(r => r.state === 'started' && sameStarter(r.starter, starter)
    && panes.some(p => p.id === r.paneId && p.cwd === r.cwd && p.provider === r.provider && (!r.runtimeRunId || p.runtimeRunId === r.runtimeRunId)))
    .map(r => ({ ...r, starterRequestId: r.requestId }));
}

export function saveStarterClosure(helper, pane, closure, { directory = starterDirectory() } = {}) {
  if (!idOk(helper.starterRequestId) || closure?.version !== 1 || closure.paneId !== pane.id || closure.daemonAbsent !== true
    || !Number.isFinite(closure.closedAt) || !idOk(closure.requestId)) throw Error('Terminal end could not be verified; its board claim remains held.');
  const file = path.join(directory, `${helper.starterRequestId}.json`), row = read(file);
  if (row.paneId !== pane.id || row.cwd !== pane.cwd || row.provider !== pane.provider || (row.runtimeRunId && row.runtimeRunId !== pane.runtimeRunId) || !['started', 'closed'].includes(row.state) || !sameStarter(row.starter, helper.starter)) throw Error('Starter binding changed.');
  const outcome = { version: 1, requestId: row.requestId, paneId: pane.id, session: row.boardSession || pane.sessionId || null, providerSession: pane.sessionId || null,
    cwd: pane.cwd, runtimeRunId: row.runtimeRunId, closure, outcome: 'closed by its recorded starter after safety checks' };
  if (row.state !== 'closed') write(file, { ...row, state: 'closed', outcome });
  const saved = read(file);
  if (saved.state !== 'closed' || JSON.stringify(saved.outcome) !== JSON.stringify(outcome)) throw Error('Closure receipt read-back failed.');
  return { file, outcome: saved.outcome };
}
