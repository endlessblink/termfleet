#!/usr/bin/env node
// A stand-in for `codex app-server`: the same JSON-RPC lines, no AI and no network.
import { createInterface } from 'node:readline';

if (process.argv[2] !== 'app-server') process.exit(2);
const send = m => process.stdout.write(`${JSON.stringify(m)}\n`);
let turn = 0;
createInterface({ input: process.stdin }).on('line', line => {
  const m = JSON.parse(line);
  if (m.method === 'initialize') return send({ id: m.id, result: { userAgent: 'fake' } });
  if (m.method === 'initialized') return;
  if (m.method === 'thread/start') return send({ id: m.id, result: { thread: { id: 'thread-1' } } });
  if (m.method === 'thread/resume') return send({ id: m.id, result: { thread: { id: m.params.threadId } } });
  if (m.method === 'turn/start') {
    const id = `turn-${++turn}`;
    const text = m.params.input[0].text;
    send({ id: m.id, result: { turn: { id, status: 'inProgress' } } });
    setTimeout(() => {
      send({ method: 'item/started', params: { threadId: 'thread-1', turnId: id, item: { id: 'c1', type: 'commandExecution', command: 'ls pages' } } });
      send({ method: 'item/completed', params: { threadId: 'thread-1', turnId: id, item: { id: 'm1', type: 'agentMessage', text: `קודקס ענה: ${text}` } } });
      send({ method: 'turn/completed', params: { threadId: 'thread-1', turn: { id, status: 'completed' } } });
    }, 50);
    return;
  }
  if (m.id !== undefined) send({ id: m.id, error: { message: 'unknown' } });
});
