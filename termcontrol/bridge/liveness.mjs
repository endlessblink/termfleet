import { requestDaemon, defaultDaemonSocket } from '../../scripts/termfleetctl.mjs';

/**
 * Whether a terminal is actually alive, taken from the terminal itself rather
 * than from what an agent last claimed. A status record can be minutes stale
 * (or written by a process that has since died); the daemon's own session list
 * cannot be. One call covers every session, so this costs a single round trip
 * however many terminals there are.
 *
 * Two facts come out of it:
 *   alive     — a listed child has no recorded exit and a known process id
 *   producing — its output grew since the last look, i.e. something is running
 */
const seen = new Map();      // id -> { bytes, at, lastGrewAt, pulse: number[] }
const QUIET_AFTER_MS = 20_000;
const PULSE_SAMPLES = 14;

/**
 * One look at a session's output size. `lastGrewAt` is the last look its output grew;
 * `lastBusyAt` the last look it grew right after growing on the look before. An idle agent
 * repaints a few bytes when its window is focused or resized (R-7214); real work keeps moving.
 */
export function observe(before, bytes, now) {
  const grew = before ? bytes > before.bytes : false;
  const delta = before ? Math.max(0, bytes - before.bytes) : 0;
  return {
    bytes, at: now, grew,
    lastGrewAt: grew ? now : before?.lastGrewAt ?? null,
    lastBusyAt: grew && before?.grew ? now : before?.lastBusyAt ?? null,
    // A short history of how much output arrived between looks. It is what
    // makes the indicator feel alive: a shape that moves, not a lamp.
    pulse: [...(before?.pulse || []), delta].slice(-PULSE_SAMPLES),
  };
}

/** A malformed/ambiguous list cannot prove that a terminal is absent. */
export function projectLivenessInventory(response, { now = Date.now(), samples = seen } = {}) {
  const sessions = response?.value?.sessions;
  if (response?.ok !== true || !Array.isArray(sessions)
    || sessions.some(s => !s || typeof s !== 'object' || Array.isArray(s) || typeof s.id !== 'string' || !s.id.trim())
    || new Set(sessions.map(s => s.id)).size !== sessions.length) {
    samples.clear();
    return { reachable: false, byId: new Map() };
  }
  const byId = new Map();

  for (const s of sessions) {
    const exited = s.lastExit && typeof s.lastExit === 'object' && !Array.isArray(s.lastExit)
      && typeof s.lastExit.success === 'boolean' && Number.isInteger(s.lastExit.code)
      && s.lastExit.code >= 0 && s.lastExit.code <= 0xffffffff && typeof s.lastExit.description === 'string'
      ? true : s.lastExit === null ? false : null;
    const pid = Number.isSafeInteger(s.pid) && s.pid > 0 ? s.pid : null;
    const runtimeRunId = typeof s.runtimeRunId === 'string' && s.runtimeRunId.trim() ? s.runtimeRunId : null;
    const processState = exited === true ? 'exited' : exited === false && pid ? 'running' : 'unknown';
    const bytes = Number.isSafeInteger(s.scrollbackBytes) && s.scrollbackBytes >= 0 ? s.scrollbackBytes : 0;
    // A stable pane can own several successive processes. Never carry a prior
    // run's output pulse across a restart, or across an uncertain observation.
    const previous = samples.get(s.id);
    const before = runtimeRunId && previous?.runtimeRunId === runtimeRunId ? previous : null;
    const next = observe(before, bytes, now);
    const { lastGrewAt, pulse } = next;
    samples.set(s.id, { ...next, runtimeRunId });

    byId.set(s.id, {
      alive: processState === 'unknown' ? null : processState === 'running',
      exited, processState, runtimeRunId, pid,
      managedAgentProvider: processState === 'running' && runtimeRunId && ['codex', 'claude'].includes(s.managedAgentProvider) ? s.managedAgentProvider : null,
      initialCwd: typeof s.initialCwd === 'string' ? s.initialCwd : null,
      // How it was started; kept after its program ends (a shell's exec replaces its own name).
      command: typeof s.command === 'string' ? s.command : null,
      bytes,
      // "Producing" means output moved within the last few seconds. Without a
      // previous sample we say nothing rather than guess.
      producing: processState === 'running' && lastGrewAt != null && now - lastGrewAt < QUIET_AFTER_MS,
      quietForMs: lastGrewAt == null ? null : now - lastGrewAt,
      // Quiet since output last moved on two looks in a row; a lone repaint does not count.
      busyQuietForMs: next.lastBusyAt == null ? null : now - next.lastBusyAt,
      firstLook: !before,
      pulse,
    });
  }

  // Sessions the daemon no longer lists have gone.
  for (const id of samples.keys()) {
    if (!byId.has(id)) samples.delete(id);
  }

  return { reachable: true, byId };
}

/** Shared by the CLI and bridge; stale provider status never overrides transport facts. */
export function projectPaneLiveness(pane, inventory) {
  const unknown = (connection, runtimeRunId = null) => ({ ...pane,
    observedProviderState: pane.observedProviderState || { turn: pane.turn ?? null, live: pane.live ?? null, workingSince: pane.workingSince ?? null },
    connection, processState: 'unknown', alive: null, exited: null, managedAgentProvider: null,
    turn: 'unknown', live: 'unknown', workingSince: null, producing: false, runtimeRunId, stalledForMs: 0,
  });
  if (inventory?.reachable !== true || !(inventory.byId instanceof Map)) return unknown('unavailable');
  const life = inventory.byId.get(pane.id);
  if (life?.sleeping === true) return { ...pane, connection: 'available', processState: 'sleeping',
    alive: true, exited: null, sleeping: true, sleptAt: life.sleptAt, turn: 'idle', producing: false, stalledForMs: 0, runtimeRunId: null, managedAgentProvider: null };
  if (life && !['running', 'exited'].includes(life.processState)) return unknown('available', life.runtimeRunId ?? null);
  if (life?.alive === true && pane.providerPresence) {
    const presence = pane.providerPresence, now = inventory.now ?? Date.now();
    const current = Number.isSafeInteger(presence.observedAt) && presence.observedAt <= now && now - presence.observedAt <= 3000
      && presence.rootPid === life.pid && presence.runtimeRunId === life.runtimeRunId
      && presence.provider === pane.provider && presence.sessionId === pane.sessionId;
    const state = current ? presence.state : 'unknown';
    if (state !== 'running' && state !== 'hosted') return { ...pane, providerPresence: { ...presence, state, ...(current ? {} : { reason: 'stale-observation' }) },
      connection: 'available', processState: life.processState, alive: true, exited: false, sleeping: false,
      runtimeRunId: life.runtimeRunId, managedAgentProvider: life.managedAgentProvider ?? null, turn: 'unknown', live: 'unknown',
      workingSince: null, producing: false, stalledForMs: 0 };
  }
  return { ...pane, connection: 'available', processState: life?.processState || (life ? 'unknown' : 'absent'),
    alive: life ? life.alive ?? null : false, exited: life?.exited ?? null,
    sleeping: false, runtimeRunId: life?.runtimeRunId ?? null, managedAgentProvider: life?.managedAgentProvider ?? null,
    producing: life?.alive === true && life.producing === true };
}

export async function liveness() {
  try {
    return projectLivenessInventory(await requestDaemon({ type: 'listSessions' }, defaultDaemonSocket()));
  } catch {
    return projectLivenessInventory(null);
  }
}

/**
 * The last line a terminal actually printed. Nothing else convinces you a
 * terminal is alive like seeing its own words change, so this is fetched only
 * for the few terminals that are moving, and kept to one short line.
 */
export async function lastLine(id) {
  try {
    const res = await requestDaemon({ type: 'snapshotSession', id }, defaultDaemonSocket());
    if (!res || res.ok !== true) return null;
    const text = String(res.value?.data || '')
      .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')   // window titles
      .replace(/\u001b\[[0-9;?]*[a-zA-Z]/g, '')                        // colours, cursor moves
      .replace(/\r/g, '\n');

    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].replace(/\s+/g, ' ');
      // Skip box-drawing chrome and bare prompts: they say nothing.
      if (/^[\u2500-\u257f\s]+$/.test(line)) continue;
      if (line.length < 2) continue;
      return line.slice(0, 120);
    }
  } catch { /* the terminal may have gone */ }
  return null;
}

/**
 * The terminal's visible screen as plain text. Menus an agent draws — slash
 * commands, permission dialogs, pickers — exist only here, so a phone that
 * cannot see this cannot use them.
 */
const renderCache = new Map();
/** The last `rows` lines of the terminal as drawn by a headless emulator, or null when it cannot be used. Cached by content. */
export async function renderScreen(raw, rows = 24) {
  try {
    if (!raw) return null;
    const key = `${raw.length}:${raw.slice(-64)}:${rows}`;
    if (renderCache.has(key)) return renderCache.get(key);
    const { default: xterm } = await import('@xterm/headless');
    const term = new xterm.Terminal({ cols: 160, rows: Math.max(rows, 50), allowProposedApi: true, convertEol: true, scrollback: 3000 });
    await new Promise((resolve) => term.write(raw, resolve));
    const buffer = term.buffer.active;
    const lines = [];
    // A long line wrapped by the emulator is still one line: callers compare whole drafts and questions, so join wrapped rows.
    for (let i = 0; i < buffer.length; i++) {
      const row = buffer.getLine(i);
      const text = row?.translateToString(!(buffer.getLine(i + 1)?.isWrapped)) ?? '';
      if (row?.isWrapped && lines.length) lines[lines.length - 1] += text; else lines.push(text);
    }
    term.dispose();
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    const out = lines.slice(-rows).join('\n');
    renderCache.set(key, out);
    if (renderCache.size > 20) renderCache.delete(renderCache.keys().next().value);
    return out;
  } catch { return null; }
}

export async function screenOf(id, rows = 24) {
  try {
    const res = await requestDaemon({ type: 'snapshotSession', id }, defaultDaemonSocket());
    if (!res || res.ok !== true) return null;

    const raw = String(res.value?.data || '');
    // A real terminal emulator draws the screen as the user sees it. Stripping codes from the scrollback drops letters and
    // whole Hebrew lines wherever an agent redraws part of the screen (Noam 9 Nov, screenshot: bullets with the text missing).
    const rendered = await renderScreen(raw, rows);
    if (rendered !== null) return rendered;
    const text = stripControlCodes(raw);

    const lines = text.split('\n');
    // Trailing blank lines are just the cursor sitting below the content.
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    return lines.slice(-rows).join('\n');
  } catch {
    return null;
  }
}

/**
 * Cursor moves are the layout: a jump to another row is a line break, a jump along the same row
 * is the gap between words. Claude Code draws its spaces with column moves and Codex draws its
 * whole screen with row;column jumps; dropping them read "Isthisaprojectyoucreated..." and
 * "Trustthisfolder?Codexcanread..." as one glued line (2026-10-26).
 */
function cursorLayout(raw) {
  let row = 0;
  return raw.replace(/\u001b\[(\d*)(?:;(\d*))?([HfdABCG])/g, (_, a, _col, cmd) => {
    if (cmd === 'H' || cmd === 'f' || cmd === 'd') { const r = Number(a) || 1; const gap = r === row ? (cmd === 'd' ? '' : ' ') : '\n'; row = r; return gap; }
    if (cmd === 'A' || cmd === 'B') { row += (cmd === 'B' ? 1 : -1) * (Number(a) || 1); return '\n'; }
    return ' ';
  });
}

/**
 * Strip the codes a terminal paints with, leaving the words. Escape sequences
 * can carry intermediate bytes before their final letter (cursor shapes are
 * the common one), and missing those leaves litter like "[0 q" scattered
 * through the text.
 */
export function stripControlCodes(raw) {
  return cursorLayout(raw
    // Operating-system commands: window titles and the like.
    .replace(/\u001b\][\s\S]*?(?:\u0007|\u001b\\)/g, ''))
    // Control sequences, including any intermediate bytes.
    .replace(/\u001b\[[0-9;?<>=]*[\u0020-\u002f]*[\u0040-\u007e]/g, '')
    // Single-character and character-set escapes.
    .replace(/\u001b[@-Z\\-_]/g, '')
    .replace(/\u001b[()*+][A-Za-z0-9]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
}
