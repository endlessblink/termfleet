#!/usr/bin/env node
// Persistent fake provider: a turn commits its effect and final snapshot before
// the bridge sees completion. No authentication, network or model calls.
import fs from 'node:fs';
const file = process.env.FAKE_RESTART_LEDGER;
const read = () => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { starts: 0, mutations: 0, methods: [] };
const out = message => process.stdout.write(`${JSON.stringify(message)}\n`);
let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buffer += chunk;
  let nl;
  while ((nl = buffer.indexOf('\n')) >= 0) {
    const message = JSON.parse(buffer.slice(0, nl)); buffer = buffer.slice(nl + 1);
    const state = read(); state.methods.push(message.method);
    let result = {};
    if (message.method === 'thread/start' || message.method === 'thread/resume') result = { thread: { id: 'original-thread' } };
    if (message.method === 'thread/turns/list') result = { data: state.turn ? [state.turn] : [], nextCursor: null };
    if (message.method === 'thread/read') result = { thread: { id: 'original-thread', turns: state.turn ? [state.turn] : [] } };
    if (message.method === 'turn/start') {
      state.starts++; state.mutations++;
      (state.inputs ||= []).push(message.params.input[0].text);
      const answer = process.env.FAKE_RESTART_HELD === '1' && state.starts === 1 ? '[question]\nWhich design looks better?\n1. Blue design\n2. Green design\n[/question]' : process.env.FAKE_RESTART_NEXT === '1'
        ? state.starts === 1 ? 'The requested calculation is 42.\n[next: Calculate seven times seven.]' : 'The next calculation is 49.\n[kept: Calculated seven times seven.]'
        : 'The requested calculation is 42.';
      state.turn = { id: `original-turn-${state.starts}`, status: 'completed', itemsView: 'full', items: [
        { type: 'userMessage', id: 'owner-input', clientId: message.params.clientUserMessageId, content: message.params.input },
        { type: 'agentMessage', id: 'final-answer', text: answer },
      ] };
      result = { turn: { ...state.turn, status: 'inProgress', items: [] } };
    }
    fs.writeFileSync(`${file}.${process.pid}.tmp`, JSON.stringify(state)); fs.renameSync(`${file}.${process.pid}.tmp`, file);
    if (message.id !== undefined && !(message.method === 'turn/start' && state.starts === 1 && process.env.FAKE_RESTART_LOST_ACK === '1')) out({ id: message.id, result });
    // Baseline reruns finish promptly, exposing duplication instead of hanging.
    if (message.method === 'turn/start' && (state.starts > 1 || process.env.FAKE_RESTART_COMPLETE === '1')) out({ method: 'turn/completed', params: { threadId: 'original-thread', turn: state.turn } });
  }
});
process.stdin.on('end', () => process.exit(0));
