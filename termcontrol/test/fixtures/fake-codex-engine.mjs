#!/usr/bin/env node
// A pretend `codex` for the always-on engine tests. `app-server` speaks the engine's line protocol; `exec` prints a one-shot run.
import fs from 'node:fs';
const mode = process.env.FAKE_ENGINE_MODE || 'ok', log = process.env.FAKE_ENGINE_LOG;
const note = (what) => { if (log) fs.appendFileSync(log, `${what}\n`); };
const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
if (process.argv[2] === 'exec') {
  note('exec');
  out({ type: 'thread.started', thread_id: 'thread-1' });
  out({ type: 'item.completed', item: { id: 'm', type: 'agent_message', text: 'One-shot answer.' } });
  out({ type: 'turn.completed', usage: { input_tokens: 5, cached_input_tokens: 0, output_tokens: 1 } });
  process.exit(0);
}
if (process.argv[2] !== 'app-server') process.exit(2);
note(`start pid ${process.pid}`);
let buffer = '', turns = 0, hanging = null;
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk; let nl;
  while ((nl = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, nl); buffer = buffer.slice(nl + 1); if (!line.trim()) continue;
    const m = JSON.parse(line);
    if (m.method === 'initialize') out({ id: m.id, result: { userAgent: 'fake' } });
    else if (m.method === 'thread/resume') { note(`resume ${m.params.threadId}`); if (mode === 'refuse-resume') out({ id: m.id, error: { code: -32000, message: 'no such conversation' } }); else out({ id: m.id, result: { thread: { id: m.params.threadId } } }); }
    else if (m.method === 'thread/start') { note('thread-start'); out({ id: m.id, result: { thread: { id: 'thread-new' } } }); }
    else if (m.method === 'turn/interrupt') { note('interrupt'); out({ id: m.id, result: {} }); if (hanging) { out({ method: 'turn/completed', params: { threadId: hanging, turn: { id: 't', items: [], status: 'interrupted' } } }); hanging = null; } }
    else if (m.method === 'turn/start') {
      turns++; const threadId = m.params.threadId; note(`turn ${turns} ${JSON.stringify(m.params.input.map((i) => i.type))} model=${m.params.model || ''} env=${process.env.TERMFLEET_BOT_TURN_ENV ? 'file' : 'none'} token=${process.env.TERMFLEET_BOT_CALLER_TOKEN ? 'in-env' : 'absent'}`);
      out({ id: m.id, result: { turn: { id: `turn-${turns}`, items: [], status: 'inProgress' } } });
      if (mode === 'die-mid-turn') { process.exit(1); }
      if (mode === 'blocked') { out({ method: 'hook/completed', params: { threadId, turnId: `turn-${turns}`, run: { eventName: 'userPromptSubmit', status: 'blocked', entries: [{ kind: 'feedback', text: 'The caller could not be confirmed.' }] } } }); out({ method: 'turn/completed', params: { threadId, turn: { id: `turn-${turns}`, items: [], status: 'completed' } } }); continue; }
      if (mode === 'hang') { hanging = threadId; continue; }
      out({ id: 9000 + turns, method: 'item/commandExecution/requestApproval', params: {} });
      out({ method: 'item/started', params: { threadId, turnId: `turn-${turns}`, item: { type: 'commandExecution', id: 'c1', command: 'termfleet-team list', status: 'inProgress' } } });
      out({ method: 'item/completed', params: { threadId, turnId: `turn-${turns}`, item: { type: 'commandExecution', id: 'c1', command: 'termfleet-team list', status: 'completed', exitCode: 0, aggregatedOutput: 'x' } } });
      out({ method: 'item/completed', params: { threadId: 'someone-else', item: { type: 'agentMessage', id: 'x', text: 'NOT MINE' } } });
      out({ method: 'item/completed', params: { threadId, turnId: `turn-${turns}`, item: { type: 'agentMessage', id: 'a1', text: `Engine answer ${turns}: ${m.params.input[0].text.slice(-20)}` } } });
      out({ method: 'thread/tokenUsage/updated', params: { threadId, turnId: `turn-${turns}`, tokenUsage: { last: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 }, total: { inputTokens: 100 * turns, cachedInputTokens: 40, outputTokens: 7 * turns, reasoningOutputTokens: 0, totalTokens: 0 } } } });
      out({ method: 'turn/completed', params: { threadId, turn: { id: `turn-${turns}`, items: [], status: 'completed' } } });
    }
  }
});
process.stdin.on('end', () => process.exit(0));
