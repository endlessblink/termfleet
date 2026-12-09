// Terminal helpers: a bot hands creation work to a visible TermFleet terminal (termfleet-child), then checks it.
// agentd keeps the list of helpers each bot started so the chat panel and the map card can show the hand-off.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { paneSidecarPath } from '../scripts/lib/agent-status-paths.mjs';

const CHILD_BIN = () => process.env.AGENTD_CHILD_BIN || 'termfleet-child';
const PROVIDERS = new Set(['claude', 'codex']);
const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh']);
const KEEP = 12;

/** Codex's own configured model, so a Codex helper never needs the bot to guess a model name. */
async function codexModel() {
  try {
    const text = await readFile(join(homedir(), '.codex', 'config.toml'), 'utf8');
    return /^model\s*=\s*"([^"]+)"/m.exec(text)?.[1] || null;
  } catch { return null; }
}

function run(bin, args, timeoutMs) {
  return new Promise(resolve => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 1 << 20 }, (error, stdout, stderr) => resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}

/** The last JSON object the CLI printed (it may print plain lines before it). */
function lastJson(text) {
  for (const line of text.trim().split('\n').reverse()) { try { const v = JSON.parse(line); if (v && typeof v === 'object') return v; } catch { /* not JSON */ } }
  try { return JSON.parse(text); } catch { return null; }
}

export class Helpers {
  constructor({ stateDir, cwd, log = () => {} }) {
    this.file = join(stateDir, 'helpers.json');
    this.dir = join(stateDir, 'helper-tasks');
    this.cwd = cwd;
    this.log = log;
    this.list = [];
  }

  async load() {
    if (existsSync(this.file)) { try { this.list = JSON.parse(await readFile(this.file, 'utf8')).helpers || []; } catch { this.list = []; } }
  }

  async save() {
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify({ helpers: this.list.slice(-KEEP) }));
    await rename(tmp, this.file);
  }

  recent() { return this.list.slice(-KEEP).map(h => ({ pane: h.pane, title: h.title, provider: h.provider, startedAt: h.startedAt })); }

  async start(input) {
    const task = String(input.task || '').trim();
    const title = String(input.title || '').trim().slice(0, 60);
    const provider = String(input.provider || '').trim();
    const why = String(input.why || '').trim();
    if (!task || !title) return { ok: false, message: 'Give the task and a short title.' };
    if (!PROVIDERS.has(provider)) return { ok: false, message: 'provider must be claude or codex.' };
    if (!why) return { ok: false, message: 'Say in "why" how hard the task is and why this agent.' };
    const effort = EFFORTS.has(input.effort) ? input.effort : 'medium';
    const model = String(input.model || '').trim() || (provider === 'claude' ? 'sonnet' : await codexModel());
    if (!model) return { ok: false, message: 'No Codex model is configured; give model.' };

    await mkdir(this.dir, { recursive: true });
    const taskFile = join(this.dir, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.md`);
    await writeFile(taskFile, task.startsWith('#') ? task : `# ${title}\n\n${task}`);
    const args = ['spawn', '--provider', provider, '--model', model, '--effort', effort, '--why', why,
      '--cwd', this.cwd, '--task-file', taskFile, '--title', title, '--goal', String(input.goal || title).slice(0, 160)];
    const out = await run(CHILD_BIN(), args, 120_000);
    const reply = lastJson(out.stdout);
    if (out.error || !reply?.childPaneId) {
      const reason = reply?.detail || reply?.reason || out.stderr.trim().split('\n').at(-1) || out.error?.message || 'no terminal id came back';
      this.log('helper-start-failed', { reason, code: out.error?.code ?? null });
      return { ok: false, message: `The helper terminal did not start: ${reason}. Check the map before trying again.` };
    }
    const helper = { pane: reply.childPaneId, title, provider, model, startedAt: Date.now(), taskFile };
    this.list.push(helper);
    await this.save();
    return { ok: true, helper, message: `Started "${title}" in terminal ${helper.pane} (${provider} ${model}). Check it with helper_status; look at its result yourself before telling Noam.` };
  }

  async status(input) {
    const pane = String(input.pane || this.list.at(-1)?.pane || '');
    if (!pane) return { ok: false, message: 'No helper has been started.' };
    const known = this.list.find(h => h.pane === pane);
    const file = paneSidecarPath(pane);
    let side = null;
    try { side = JSON.parse(await readFile(file, 'utf8')); } catch { /* not written yet */ }
    if (!side) return { ok: true, message: `${known?.title || pane}: no status yet (the terminal may still be starting).` };
    const age = side.updatedAt ? Math.round((Date.now() - side.updatedAt) / 1000) : null;
    const turn = side.turn || side.state || 'unknown';
    const now = side.now || side.narration || side.statedTask || '';
    const recent = (side.recent || []).slice(-3).map(r => r.text).filter(Boolean);
    return { ok: true, message: [`${known?.title || pane}: ${turn === 'idle' ? 'finished its turn (idle)' : `working (${turn})`}`,
      now && `now: ${now}`, recent.length && `recent: ${recent.join(' | ')}`, age !== null && `updated ${age}s ago`].filter(Boolean).join('\n') };
  }
}
