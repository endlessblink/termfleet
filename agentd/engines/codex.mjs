// Codex through its official app server (`codex app-server`), signed in with Noam's ChatGPT login. The server is the
// interface OpenAI ships for tools like this one: it reports by itself when a turn starts, each item, and the end.
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { activityLine } from './activity.mjs';

const toml = value => JSON.stringify(value); // TOML strings and arrays of strings are valid JSON

export class CodexEngine extends EventEmitter {
  /** agent: { id, cwd, rules, model?, sandbox? }; tools: { command, args, env } the agentd tool server. */
  constructor({ agent, tools, sessionId = null, bin = process.env.AGENTD_CODEX_BIN || 'codex', log = () => {}, requestMs = 60_000 }) {
    super();
    Object.assign(this, { agent, tools, threadId: sessionId, bin, log, requestMs });
    this.child = null;
    this.nextId = 1;
    this.waiting = new Map();
    this.current = null; // { resolve, text: [], turnId }
    this.buffer = '';
    this.loadedThread = null;
  }

  get sessionId() { return this.threadId; }

  args() {
    const env = Object.entries(this.tools.env || {}).map(([k, v]) => `${k}=${toml(v)}`).join(',');
    return ['app-server',
      '-c', `mcp_servers.agentd.command=${toml(this.tools.command)}`,
      '-c', `mcp_servers.agentd.args=[${this.tools.args.map(toml).join(',')}]`,
      ...(env ? ['-c', `mcp_servers.agentd.env={${env}}`] : [])];
  }

  async ensure() {
    if (this.child && !this.child.exited) return;
    const child = spawn(this.bin, this.args(), { cwd: this.agent.cwd, env: { ...process.env }, stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    this.child = child;
    child.exited = false;
    this.loadedThread = null;
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => this.read(chunk));
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', text => { stderr = (stderr + text).slice(-2000); });
    const gone = why => {
      if (child.exited) return;
      child.exited = true;
      if (this.child === child) this.child = null;
      for (const { reject, timer } of this.waiting.values()) { clearTimeout(timer); reject(new Error(why)); }
      this.waiting.clear();
      this.log('codex-exit', { why, stderr: stderr.slice(-500) });
      this.finish({ ok: false, error: why });
    };
    child.on('error', error => gone(error.message));
    child.on('close', (code, signal) => gone(`Codex stopped (${signal || code})`));
    await this.request('initialize', { clientInfo: { name: 'termfleet-agentd', title: 'TermFleet', version: '1' } });
    this.write({ method: 'initialized' });
  }

  write(message) { try { this.child?.stdin.write(`${JSON.stringify(message)}\n`); } catch { /* close handler reports it */ } }

  request(method, params) {
    if (!this.child || this.child.exited) return Promise.reject(new Error('Codex is not running.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting.delete(id); reject(new Error(`Codex did not answer ${method} in time.`)); }, this.requestMs);
      timer.unref();
      this.waiting.set(id, { resolve, reject, timer });
      this.write({ id, method, params });
    });
  }

  read(chunk) {
    this.buffer += chunk;
    let at;
    while ((at = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, at).trim();
      this.buffer = this.buffer.slice(at + 1);
      if (!line) continue;
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      if (message.id !== undefined && message.method) {
        // Codex asking the host (an approval). This agent runs with approvals off; refuse clearly instead of hanging.
        this.write({ id: message.id, error: { code: -32601, message: 'agentd answers no approval requests; approvals are off for this agent.' } });
      } else if (message.id !== undefined) {
        const pending = this.waiting.get(message.id);
        if (!pending) continue;
        this.waiting.delete(message.id);
        clearTimeout(pending.timer);
        if (message.error) pending.reject(new Error(message.error.message || 'Codex refused the request.'));
        else pending.resolve(message.result);
      } else if (message.method) this.notify(message.method, message.params || {});
    }
  }

  notify(method, params) {
    const current = this.current;
    if (!current) return;
    if (params.threadId && params.threadId !== this.threadId) return;
    const turnId = params.turnId || params.turn?.id;
    if (current.turnId && turnId && turnId !== current.turnId) return;
    const item = params.item || {};
    if (method === 'item/started') {
      const input = item.type === 'commandExecution' ? { command: item.command } : item.type === 'webSearch' ? { query: item.query } : item.type === 'fileChange' ? { path: item.changes?.[0]?.path } : {};
      const line = item.type === 'mcpToolCall' ? activityLine(`mcp__${item.server}__${item.tool}`, item.arguments) : ['agentMessage', 'reasoning', 'userMessage', 'plan'].includes(item.type) ? null : activityLine(item.type, input);
      if (line) this.emit('event', { type: 'activity', text: line });
    } else if (method === 'item/completed' && item.type === 'agentMessage' && item.text?.trim()) {
      current.text.push(item.text);
    } else if (method === 'thread/tokenUsage/updated') {
      current.usage = params.tokenUsage?.total || current.usage;
    } else if (method === 'account/rateLimits/updated') {
      // Same shape as Claude's report, so the chat shows one meter for both: each window's used share and reset time.
      const raw = params.rateLimits || params;
      const unifiedWindows = Object.fromEntries(['primary', 'secondary'].filter(k => raw[k] && Number.isFinite(Number(raw[k].usedPercent)))
        .map(k => [k, { utilization: Number(raw[k].usedPercent) / 100, resetsAt: raw[k].resetsAt ?? null }]));
      this.emit('event', { type: 'limit', info: { ...raw, unifiedWindows } });
    } else if (method === 'error' && params.willRetry !== true) {
      current.error = params.error?.message || 'Codex reported an error';
    } else if (method === 'turn/completed') {
      const status = params.turn?.status;
      if (status === 'completed') this.finish({ ok: true, text: current.text.join('\n\n'), usage: current.usage });
      else this.finish({ ok: false, error: params.turn?.error?.message || current.error || (status === 'interrupted' ? 'interrupted' : 'Codex turn failed') });
    }
  }

  finish(result) {
    const current = this.current;
    if (!current) return;
    this.current = null;
    current.resolve({ ...result, sessionId: this.threadId });
  }

  get busy() { return Boolean(this.current); }

  async open() {
    await this.ensure();
    const base = { cwd: this.agent.cwd, approvalPolicy: 'never', sandbox: this.agent.sandbox || 'workspace-write',
      ...(this.agent.rules ? { developerInstructions: this.agent.rules } : {}), ...(this.agent.model ? { model: this.agent.model } : {}) };
    if (this.threadId && this.loadedThread !== this.threadId) {
      await this.request('thread/resume', { threadId: this.threadId, ...base });
    } else if (!this.threadId) {
      const started = await this.request('thread/start', base);
      if (!started?.thread?.id) throw new Error('Codex opened no conversation.');
      this.threadId = started.thread.id;
      this.emit('event', { type: 'session', id: this.threadId });
    }
    this.loadedThread = this.threadId;
  }

  /** One turn; never rejects. */
  turn(text) {
    if (this.stopped) return Promise.resolve({ ok: false, error: 'stopped' });
    if (this.current) return Promise.resolve({ ok: false, error: 'busy' });
    return new Promise(resolve => {
      this.current = { resolve, text: [], turnId: null };
      (async () => {
        await this.open();
        const started = await this.request('turn/start', { threadId: this.threadId, input: [{ type: 'text', text, text_elements: [] }], ...(this.agent.model ? { model: this.agent.model } : {}) });
        if (this.current) this.current.turnId = started?.turn?.id || null;
      })().catch(error => this.finish({ ok: false, error: error.message }));
    });
  }

  /** Codex takes the model per turn, so the switch applies from the next turn without a restart. */
  setModel(model) { this.agent.model = model || undefined; }

  interrupt() {
    const turnId = this.current?.turnId;
    if (turnId) this.request('turn/interrupt', { threadId: this.threadId, turnId }).catch(() => this.kill());
    else this.kill();
  }

  kill() {
    const child = this.child;
    if (!child || child.exited) return;
    try { process.kill(-child.pid, 'SIGTERM'); } catch { try { child.kill('SIGTERM'); } catch { /* gone */ } }
    setTimeout(() => { if (!child.exited) { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } } }, 3000).unref();
  }

  /** For good: no later turn starts the app server again. */
  stop() { this.stopped = true; this.kill(); }
}
