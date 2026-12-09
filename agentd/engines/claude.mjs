// Claude through the official Claude Code CLI, as it is, signed in with Noam's own subscription. agentd never touches
// the sign-in: it starts `claude` the same way he would, in print mode with a JSON event stream, and reads what the
// CLI itself reports (session, each tool it starts, its text, the end of the turn).
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { activityLine } from './activity.mjs';

export const DEFAULT_CLAUDE_TOOLS = ['Bash', 'Read', 'Edit', 'MultiEdit', 'Write', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Task', 'TodoWrite', 'mcp__agentd'];

export class ClaudeEngine extends EventEmitter {
  /**
   * agent: { id, cwd, rules, model?, extraDirs?, allowedTools?, permissionMode? }
   * tools: { command, args, env } the agentd tool server Claude starts as its MCP server.
   */
  constructor({ agent, tools, sessionId = null, bin = process.env.AGENTD_CLAUDE_BIN || 'claude', log = () => {} }) {
    super();
    Object.assign(this, { agent, tools, sessionId, bin, log });
    this.child = null;
    this.current = null; // the turn in flight: { resolve, text }
    this.buffer = '';
  }

  args() {
    const a = this.agent;
    const mcp = { mcpServers: { agentd: { type: 'stdio', command: this.tools.command, args: this.tools.args, env: this.tools.env } } };
    return ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--permission-mode', a.permissionMode || 'dontAsk',
      '--allowedTools', ...(a.allowedTools || DEFAULT_CLAUDE_TOOLS),
      '--mcp-config', JSON.stringify(mcp), '--strict-mcp-config',
      ...(a.rules ? ['--append-system-prompt', a.rules] : []),
      ...(a.model ? ['--model', a.model] : []),
      ...(a.extraDirs || []).flatMap(dir => ['--add-dir', dir]),
      ...(this.sessionId ? ['--resume', this.sessionId] : [])];
  }

  ensure() {
    if (this.child && !this.child.exited) return;
    const child = spawn(this.bin, this.args(), { cwd: this.agent.cwd, env: { ...process.env }, stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    this.child = child;
    child.exited = false;
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => this.read(chunk));
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', text => { stderr = (stderr + text).slice(-2000); });
    const gone = (why) => {
      if (child.exited) return;
      child.exited = true;
      // A CLI retired for a model switch must never end the turn of the CLI that replaced it.
      const mine = this.child === child;
      if (mine) this.child = null;
      this.log('claude-exit', { why, stderr: stderr.slice(-500), retired: !mine });
      if (mine) this.finish({ ok: false, error: stderr.trim().split('\n').pop() || why });
    };
    child.on('error', error => gone(error.message));
    child.on('close', (code, signal) => gone(`Claude Code stopped (${signal || code})`));
  }

  read(chunk) {
    this.buffer += chunk;
    let at;
    while ((at = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, at).trim();
      this.buffer = this.buffer.slice(at + 1);
      if (!line) continue;
      let event;
      try { event = JSON.parse(line); } catch { continue; }
      this.handle(event);
    }
  }

  handle(event) {
    if (event.session_id && event.session_id !== this.sessionId) {
      this.sessionId = event.session_id;
      this.emit('event', { type: 'session', id: event.session_id });
    }
    if (event.type === 'assistant') {
      for (const block of event.message?.content || []) {
        if (block.type === 'tool_use') {
          const line = activityLine(block.name, block.input);
          if (line) this.emit('event', { type: 'activity', text: line });
        } else if (block.type === 'text' && block.text?.trim() && this.current) {
          this.current.text.push(block.text);
        }
      }
    } else if (event.type === 'result') {
      const text = typeof event.result === 'string' && event.result.trim() ? event.result : (this.current?.text.join('\n\n') ?? '');
      if (event.is_error || (event.subtype && event.subtype !== 'success')) this.finish({ ok: false, error: text || event.subtype || 'Claude reported an error', usage: event.usage });
      else this.finish({ ok: true, text, usage: event.usage, cost: event.total_cost_usd });
    } else if (event.type === 'rate_limit_event' || event.type === 'system' && event.subtype === 'rate_limit') {
      this.emit('event', { type: 'limit', info: event.rate_limit_info || event });
    }
  }

  finish(result) {
    const current = this.current;
    if (!current) return;
    this.current = null;
    current.resolve({ ...result, sessionId: this.sessionId });
    if (this.restartAfterTurn) { this.restartAfterTurn = false; this.retire(); }
  }

  /** A new model takes effect from the next turn: the running CLI is retired and the next one resumes the same session. */
  setModel(model) {
    this.agent.model = model || undefined;
    if (this.current) this.restartAfterTurn = true; else this.retire();
  }

  retire() { const child = this.child; this.child = null; this.kill(child); }

  get busy() { return Boolean(this.current); }

  /** One turn: resolves when Claude reports the turn's end, or when the CLI stops. Never rejects. */
  turn(text) {
    if (this.stopped) return Promise.resolve({ ok: false, error: 'stopped' });
    if (this.current) return Promise.resolve({ ok: false, error: 'busy' });
    return new Promise(resolve => {
      this.current = { resolve, text: [] };
      try {
        this.ensure();
        this.child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`);
      } catch (error) { this.finish({ ok: false, error: error.message }); }
    });
  }

  /** Stops the turn in flight. Print mode has no in-band interrupt, so the CLI is stopped; the session resumes next turn. */
  interrupt() { this.kill(); }

  kill(child = this.child) {
    if (!child || child.exited) return;
    try { process.kill(-child.pid, 'SIGTERM'); } catch { try { child.kill('SIGTERM'); } catch { /* gone */ } }
    setTimeout(() => { if (!child.exited) { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } } }, 3000).unref();
  }

  /** For good: no later turn starts the CLI again. */
  stop() { this.stopped = true; this.kill(); }
}
