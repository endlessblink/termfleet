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
let buffer = '', turns = 0, hanging = null, observedTurn = null;
const stateFile = log ? `${log}.turn.json` : null;
if (stateFile && fs.existsSync(stateFile)) observedTurn = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk; let nl;
  while ((nl = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, nl); buffer = buffer.slice(nl + 1); if (!line.trim()) continue;
    const m = JSON.parse(line);
    if (m.method === 'initialize') {
      if (mode === 'slow-open') setTimeout(() => out({ id: m.id, result: { userAgent: 'fake' } }), 100);
      else out({ id: m.id, result: { userAgent: 'fake' } });
    }
    else if (m.method === 'thread/resume') { note(`resume ${m.params.threadId}`); if (mode === 'refuse-resume') out({ id: m.id, error: { code: -32000, message: 'no such conversation' } }); else out({ id: m.id, result: { thread: { id: m.params.threadId } } }); }
    else if (m.method === 'thread/start') { note('thread-start'); out({ id: m.id, result: { thread: { id: 'thread-new' } } }); }
    else if (m.method === 'thread/turns/list') {
      note('read-turns');
      out({ id: m.id, result: { data: observedTurn ? [observedTurn] : [], nextCursor: null } });
      if (mode === 'lost-ack-active' && observedTurn) {
        setTimeout(() => {
          const item = { type: 'agentMessage', id: 'recovered-answer', text: 'Original work completed.' };
          observedTurn.items.push(item); observedTurn.status = 'completed';
          out({ method: 'item/completed', params: { threadId: m.params.threadId, turnId: observedTurn.id, item } });
          out({ method: 'turn/completed', params: { threadId: m.params.threadId, turn: observedTurn } });
        }, 50);
      }
    }
    else if (m.method === 'turn/interrupt') { note('interrupt'); out({ id: m.id, result: {} }); if (hanging) { out({ method: 'turn/completed', params: { threadId: hanging, turn: { id: m.params.turnId, items: [], status: 'interrupted' } } }); hanging = null; } }
    else if (m.method === 'turn/start') {
      turns++; const threadId = m.params.threadId; note(`turn ${turns} ${JSON.stringify(m.params.input.map((i) => i.type))} model=${m.params.model || ''} env=${process.env.TERMFLEET_BOT_TURN_ENV ? 'file' : 'none'} token=${process.env.TERMFLEET_BOT_CALLER_TOKEN ? 'in-env' : 'absent'}`);
      if (mode === 'queue-probe') {
        const turnId = `turn-${turns}`, requested = m.params.input[0].text.slice(-9);
        const identity = () => JSON.parse(fs.readFileSync(process.env.TERMFLEET_BOT_TURN_ENV, 'utf8')).env.TERMFLEET_BOT_TURN_ID;
        note(`identity-at-start ${requested} ${identity()}`);
        out({ id: m.id, result: { turn: { id: turnId, status: 'inProgress', items: [] } } });
        setTimeout(() => {
          note(`identity-at-end ${requested} ${identity()}`);
          out({ method: 'item/completed', params: { threadId, turnId, item: { type: 'agentMessage', id: `${turnId}-answer`, text: requested } } });
          out({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed', items: [] } } });
        }, 60);
        continue;
      }
      if (mode === 'die-after-work') {
        const completed = { id: 'completed-before-crash', status: 'completed', items: [
          { type: 'userMessage', id: 'user-1', clientId: m.params.clientUserMessageId, content: m.params.input },
          { type: 'agentMessage', id: 'original-answer', text: 'Work survived the engine restart.' },
        ] };
        fs.writeFileSync(stateFile, JSON.stringify(completed));
        process.exit(1);
      }
      if (mode.startsWith('lost-ack')) {
        const user = { type: 'userMessage', id: 'user-1', clientId: mode === 'lost-ack-wrong-client' ? 'another-request' : m.params.clientUserMessageId, content: m.params.input };
        observedTurn = mode === 'lost-ack-missing' ? null : { id: `turn-${turns}`, status: mode === 'lost-ack-active' ? 'inProgress' : 'completed', items: [user], itemsView: 'full' };
        if (observedTurn?.status === 'completed') observedTurn.items.push({ type: 'agentMessage', id: 'recovered-answer', text: 'Original work completed.' });
        if (mode === 'lost-ack-active') observedTurn.items.push({ type: 'agentMessage', id: 'recovered-answer', text: 'Partial output' });
        if (mode === 'lost-ack-tool') {
          const item = { type: 'commandExecution', id: 'recovered-tool', command: 'termfleet-team list', status: 'completed', exitCode: 0, aggregatedOutput: 'finished once' };
          observedTurn.items.splice(1, 0, item);
          out({ method: 'item/started', params: { threadId, turnId: observedTurn.id, item: { ...item, status: 'inProgress', exitCode: null } } });
          // A terminal notification can precede the history response. Its empty
          // items must not close the stream before history supplies the result.
          out({ method: 'turn/completed', params: { threadId, turn: { ...observedTurn, items: [] } } });
        }
        continue;
      }
      if (mode === 'late-prior-turn') {
        out({ method: 'item/completed', params: { threadId, turnId: 'old-turn', item: { type: 'agentMessage', id: 'old-answer', text: 'WRONG OLD ANSWER' } } });
        out({ method: 'turn/completed', params: { threadId, turn: { id: 'old-turn', items: [], status: 'completed' } } });
      }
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
