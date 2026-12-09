// The desktop map's view of agentd: one small file in the app's agent-status folder, rewritten when any agent's
// state changes. The app already reads that folder (agent_status_read_sidecar), so the map needs no new channel.
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const CARDS_FILE = 'agentd-cards.json';
const DEFAULT_DIR = join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'terminal-workspace', 'agent-status');
const KINDS = new Set(['working', 'needs-you', 'stalled', 'failed', 'idle']);

/** One card per agent: the one line the map shows, and whether Noam is needed. */
export function cardOf(summary, baseUrl) {
  const status = summary.status || {};
  const kind = KINDS.has(status.kind) ? status.kind : summary.working ? 'working' : 'idle';
  const usage = Object.values(status.limit?.unifiedWindows || {}).map(w => Number(w?.utilization)).filter(Number.isFinite);
  return {
    id: summary.id, name: summary.name, engine: summary.engineName || summary.engine, kind,
    line: status.line || summary.steps?.at(-1) || '',
    steps: summary.steps?.length || 0, queued: summary.queued || 0,
    startedAt: summary.startedAt ?? null, since: status.since ?? null,
    helpers: (summary.helpers || []).slice(-3),
    usedPercent:usage.length ? Math.round(Math.max(...usage) * 100) : null,
    chat: `${baseUrl}/#${encodeURIComponent(summary.id)}`,
  };
}

/** Coalesces bursts of changes into one write a moment later; writes atomically so the app never reads half a file. */
export function cardWriter({ dir = process.env.AGENTD_CARDS_DIR || DEFAULT_DIR, list, baseUrl, log = () => {}, delayMs = 250 }) {
  let timer = null; let writing = Promise.resolve(); let closed = false;
  const write = async () => {
    const body = JSON.stringify({ v: 1, at: Date.now(), agents: list().map(s => cardOf(s, baseUrl)) });
    try {
      await mkdir(dir, { recursive: true });
      const tmp = join(dir, `.${CARDS_FILE}.${process.pid}.tmp`);
      await writeFile(tmp, body);
      await rename(tmp, join(dir, CARDS_FILE));
    } catch (error) { log('cards-write-failed', { error: error.message }); }
  };
  const flush = () => { timer = null; writing = writing.then(write); return writing; };
  return {
    touch() { if (closed || timer) return; timer = setTimeout(flush, delayMs); },
    async close() { closed = true; if (timer) { clearTimeout(timer); flush(); } await writing; },
  };
}
