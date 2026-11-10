// S2.95 (Noam R-25979: "the speed must be much much faster"). Measured 9 Nov on real turns: every message spent 15-24 s
// loading the bot's whole conversation again before any work. Here one engine per bot stays running with the conversation
// loaded (`codex app-server`: thread/resume once, then turn/start per message), so a later message goes straight to work.
//
// A turn is handed back as an object shaped like the child process the bridge already reads: the same output lines the
// one-shot run prints (thread.started, item.started, item.completed, turn.completed), so everything after it is unchanged.
// Anything that goes wrong BEFORE the turn is accepted ends with code FALLBACK and the caller runs the turn the old way.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

export const FALLBACK = 75;
// Nobody is at a bot's keyboard: the same write-limited box and never-ask rule as the one-shot run, stated outright, not left to defaults.
const SAFETY = { approvalPolicy: 'never', sandbox: 'workspace-write' };
const snake = (word) => String(word || '').replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** One engine item in the shape of the one-shot run's item. Pure. */
export function execItem(item = {}) {
  if (item.type === 'agentMessage') return { id: item.id, type: 'agent_message', text: item.text || '' };
  if (item.type === 'commandExecution') return { id: item.id, type: 'command_execution', command: item.command, aggregated_output: item.aggregatedOutput ?? '', exit_code: item.exitCode ?? null, status: snake(item.status) };
  if (item.type === 'mcpToolCall') return { id: item.id, type: 'mcp_tool_call', server: item.server, tool: item.tool, arguments: item.arguments ?? {}, status: snake(item.status), error: item.error ?? null };
  return { id: item.id, type: snake(item.type) };
}

/** Which bots use the engine: a small file read on every turn, so it can be turned off without a release. */
export function engineEnabledFor(botId, { env = process.env, file = path.join(env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol'), 'engine.json') } = {}) {
  if (env.TC_CODEX_ENGINE === '0') return false;
  if (env.TC_CODEX_ENGINE === 'all') return true;
  try { const bots = JSON.parse(fs.readFileSync(file, 'utf8')).bots; return Array.isArray(bots) && bots.includes(botId); } catch { return false; }
}

class Engine {
  constructor({ key, bin, args, cwd, env, spawnImpl, onGone }) {
    this.key = key; this.nextId = 1; this.waiting = new Map(); this.threadId = null; this.turn = null; this.gone = false; this.buffer = '';
    this.child = spawnImpl(bin, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    this.child.stdin.on('error', () => {});
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => this.read(chunk));
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk) => { this.stderr = `${this.stderr || ''}${chunk}`.slice(-4000); });
    const end = (why) => {
      if (this.gone) return;
      this.gone = true;
      for (const { reject, timer } of this.waiting.values()) { clearTimeout(timer); reject(new Error(why)); }
      this.waiting.clear();
      this.turn?.engineGone();
      onGone?.(this);
    };
    this.child.on('error', (error) => end(String(error.message || error)));
    this.child.on('close', () => end('The bot engine stopped.'));
  }

  read(chunk) {
    this.buffer += chunk;
    let nl;
    while ((nl = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, nl); this.buffer = this.buffer.slice(nl + 1);
      if (!line.trim()) continue;
      let message; try { message = JSON.parse(line); } catch { continue; }
      if (message.id !== undefined && message.method) {
        // The engine asking the host something (an approval, a question). Nobody is at a bot's keyboard: refuse, never hang.
        this.write({ id: message.id, error: { code: -32601, message: 'This host answers no requests; continue without it.' } });
      } else if (message.id !== undefined) {
        const pending = this.waiting.get(message.id);
        if (!pending) continue;
        this.waiting.delete(message.id); clearTimeout(pending.timer);
        if (message.error) pending.reject(new Error(String(message.error.message || 'The bot engine refused the request.'))); else pending.resolve(message.result);
      } else if (message.method) this.turn?.notify(message.method, message.params || {});
    }
  }

  write(message) { if (!this.gone) { try { this.child.stdin.write(`${JSON.stringify(message)}\n`); } catch { /* the close handler reports it */ } } }

  request(method, params, timeoutMs) {
    if (this.gone) return Promise.reject(new Error('The bot engine is not running.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting.delete(id); reject(new Error(`The bot engine did not answer ${method} in time.`)); }, timeoutMs);
      timer.unref?.();
      this.waiting.set(id, { resolve, reject, timer });
      this.write({ id, method, params });
    });
  }

  stop() {
    if (this.gone) return;
    const send = (signal) => { try { process.kill(-this.child.pid, signal); } catch { try { this.child.kill(signal); } catch { /* already gone */ } } };
    send('SIGTERM');
    setTimeout(() => { if (!this.gone) send('SIGKILL'); }, 3000).unref?.();
  }
}

export class CodexEngines {
  constructor({ spawnImpl = spawn, idleMs = 30 * 60_000, max = 4, startMs = 20_000, resumeMs = 180_000, turnStartMs = 60_000 } = {}) {
    Object.assign(this, { spawnImpl, idleMs, max, startMs, resumeMs, turnStartMs });
    this.engines = new Map(); // bot id -> Engine
    this.idleTimers = new Map();
  }

  stop(botId) { const engine = this.engines.get(botId); this.engines.delete(botId); clearTimeout(this.idleTimers.get(botId)); this.idleTimers.delete(botId); engine?.stop(); }
  stopAll() { for (const id of [...this.engines.keys()]) this.stop(id); }

  async ready(botId, spec) {
    const key = createHash('sha256').update(spec.key || JSON.stringify([spec.bin, spec.args, spec.cwd])).digest('hex');
    let engine = this.engines.get(botId);
    // Changed settings (a newly allowed folder, a new model setup) need a fresh engine; so does a dead one.
    if (engine && (engine.gone || engine.key !== key)) { this.stop(botId); engine = null; }
    if (engine?.turn) throw new Error('The bot engine is still busy with another turn.');
    if (!engine) {
      // Never more than `max` engines: the one unused longest makes room.
      if (this.engines.size >= this.max) { const idle = [...this.engines.entries()].filter(([, e]) => !e.turn).sort((a, b) => (a[1].usedAt || 0) - (b[1].usedAt || 0))[0]; if (!idle) throw new Error('Too many bot engines are busy.'); this.stop(idle[0]); }
      engine = new Engine({ key, bin: spec.bin, args: spec.args, cwd: spec.cwd, env: spec.env, spawnImpl: this.spawnImpl, onGone: (gone) => { if (this.engines.get(botId) === gone) this.engines.delete(botId); } });
      this.engines.set(botId, engine);
      await engine.request('initialize', { clientInfo: { name: 'termfleet-bridge', title: 'TermFleet', version: '1' } }, this.startMs);
      engine.write({ method: 'initialized' });
    }
    if (spec.threadId && engine.threadId !== spec.threadId) {
      await engine.request('thread/resume', { threadId: spec.threadId, cwd: spec.cwd, ...SAFETY }, this.resumeMs);
      engine.threadId = spec.threadId;
    } else if (!spec.threadId) {
      const started = await engine.request('thread/start', { cwd: spec.cwd, ...SAFETY }, this.startMs);
      engine.threadId = started?.thread?.id;
      if (!engine.threadId) throw new Error('The bot engine opened no conversation.');
    }
    return engine;
  }

  /**
   * One turn. Returns at once an object shaped like a child process (stdout, stderr, kill, 'close').
   * spec: { bin, args, cwd, env, envKey, threadId, prompt, images, model, effort }.
   */
  turn(botId, spec) {
    const child = new EventEmitter();
    child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.pid = undefined;
    let engine = null, turnId = null, usage = null, closed = false, accepted = false, interrupted = false;
    const line = (event) => { if (!closed) child.stdout.write(`${JSON.stringify(event)}\n`); };
    const close = (code, signal = null) => {
      if (closed) return;
      closed = true;
      if (engine) { engine.turn = null; engine.usedAt = Date.now(); }
      clearTimeout(this.idleTimers.get(botId));
      const timer = setTimeout(() => { if (!this.engines.get(botId)?.turn) this.stop(botId); }, this.idleMs);
      timer.unref?.(); this.idleTimers.set(botId, timer);
      child.stdout.end(); child.stderr.end();
      setImmediate(() => child.emit('close', code, signal));
    };
    const handle = {
      notify: (method, params) => {
        if (params.threadId && engine && params.threadId !== engine.threadId) return;
        if (method === 'item/started' || method === 'item/completed') line({ type: method === 'item/started' ? 'item.started' : 'item.completed', item: execItem(params.item) });
        else if (method === 'thread/tokenUsage/updated') usage = params.tokenUsage?.total || usage;
        // One of the owner's standing rules stopped the message before the model saw it (real test 10 Nov: the turn then 'completed' with no answer and no reason). Say why.
        else if (method === 'hook/completed' && params.run?.eventName === 'userPromptSubmit' && params.run?.status === 'blocked') line({ type: 'error', message: `The message was stopped before the bot saw it: ${String((params.run.entries || []).map((entry) => entry.text).filter(Boolean).join(' ') || 'no reason given').slice(0, 300)}` });
        else if (method === 'error' && params.willRetry !== true) line({ type: 'error', message: String(params.error?.message || 'The run failed.') });
        else if (method === 'turn/completed') {
          const status = params.turn?.status;
          if (status === 'completed') { line({ type: 'turn.completed', usage: usage ? { input_tokens: usage.inputTokens, cached_input_tokens: usage.cachedInputTokens, output_tokens: usage.outputTokens } : undefined }); close(0); }
          else if (status === 'interrupted') close(interrupted ? 130 : 1);
          else { line({ type: 'turn.failed', error: { message: String(params.turn?.error?.message || 'The run failed.') } }); close(1); }
        }
      },
      // The engine died under a running turn: the same as a one-shot run killed from outside, which the bridge re-runs.
      engineGone: () => close(null, 'SIGKILL'),
    };
    child.kill = (signal = 'SIGTERM') => {
      if (closed) return false;
      if (signal === 'SIGKILL' || !engine || !turnId) { this.stop(botId); if (!engine) close(null, 'SIGKILL'); return true; }
      interrupted = true;
      engine.request('turn/interrupt', { threadId: engine.threadId, turnId }, 5000).catch(() => this.stop(botId));
      return true;
    };
    (async () => {
      try {
        engine = await this.ready(botId, spec);
        engine.turn = handle;
        line({ type: 'thread.started', thread_id: engine.threadId });
        const input = [{ type: 'text', text: spec.prompt, text_elements: [] }, ...(spec.images || []).map((file) => ({ type: 'localImage', path: file }))];
        const started = await engine.request('turn/start', { threadId: engine.threadId, input, ...(spec.model ? { model: spec.model } : {}), ...(spec.effort ? { effort: spec.effort } : {}) }, this.turnStartMs);
        turnId = started?.turn?.id || null;
        accepted = true;
      } catch (error) {
        if (closed) return;
        // Nothing of this turn has run: stop the engine (so the old way never shares its conversation) and let the caller fall back.
        child.stderr.write(`[engine] ${String(error.message || error)}\n`);
        if (engine) engine.turn = null;
        this.stop(botId);
        close(accepted ? 1 : FALLBACK);
      }
    })();
    return child;
  }
}

export const codexEngines = new CodexEngines();
process.once('exit', () => codexEngines.stopAll());
