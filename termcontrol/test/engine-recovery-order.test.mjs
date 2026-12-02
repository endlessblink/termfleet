// Self-contained so the identical regression can exercise the installed source
// revision without copying a newer fixture or production helper into it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { CodexEngines } from '../bridge/codex-engine.mjs';
import { runBrain } from '../bridge/bot-run.mjs';

test('lost ACK merges observed tool start and saved completion before terminal notification', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-order-proof-'));
  let dispatches = 0, historyReads = 0;
  const engines = new CodexEngines({ turnStartMs: 30, spawnImpl() {
    const child = new EventEmitter();
    child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.kill = () => { child.emit('close', 0); return true; };
    let input = '', turn;
    const send = value => child.stdout.write(`${JSON.stringify(value)}\n`);
    child.stdin.on('data', chunk => {
      input += chunk; let nl;
      while ((nl = input.indexOf('\n')) >= 0) {
        const message = JSON.parse(input.slice(0, nl)); input = input.slice(nl + 1);
        const { id, method, params } = message;
        if (method === 'initialize') send({ id, result: { userAgent: 'ordering-proof' } });
        else if (method === 'thread/resume') send({ id, result: { thread: { id: params.threadId } } });
        else if (method === 'turn/start') {
          dispatches++;
          const item = { type: 'commandExecution', id: 'tool-1', command: 'termfleet-team list', status: 'completed', exitCode: 0, aggregatedOutput: 'done' };
          turn = { id: 'turn-1', status: 'completed', itemsView: 'full', items: [
            { type: 'userMessage', id: 'owner-1', clientId: params.clientUserMessageId, content: params.input }, item,
            { type: 'agentMessage', id: 'answer-1', text: 'Original result.' },
          ] };
          send({ method: 'item/started', params: { threadId: params.threadId, turnId: turn.id, item: { ...item, status: 'inProgress', exitCode: null } } });
          send({ method: 'turn/completed', params: { threadId: params.threadId, turn: { ...turn, items: [] } } });
          // Suppress only the start response. The task itself has completed.
        } else if (method === 'thread/turns/list') {
          historyReads++;
          send({ id, result: { data: [turn], nextCursor: null } });
        }
      }
    });
    return child;
  } });
  t.after(() => { engines.stopAll(); fs.rmSync(dir, { recursive: true, force: true }); });
  const events = [];
  const result = await runBrain({ id: 'ordering-proof', name: 'Ordering proof', provider: 'codex', cwd: dir, sessions: { codex: 'thread-1' } },
    'Perform the task once.', { bins: { codex: process.execPath }, engines, logPath: path.join(dir, 'run.log'), timeoutMs: 2000,
      env: { ...process.env, TC_CONFIG_DIR: dir, TC_CODEX_ENGINE: 'all', TERMFLEET_GENTLE_BRAINS: '0' },
      onEvent: event => events.push(event) });
  assert.equal(result.error, null);
  assert.equal(result.text, 'Original result.');
  assert.equal(dispatches, 1); assert.equal(historyReads, 1);
  assert.deepEqual(events.flatMap(event => event.step?.id === 'tool-1' ? ['started'] : event.outcome?.id === 'tool-1' ? ['completed'] : []),
    ['started', 'completed'], 'saved completion must settle the actual observed start');
  assert.equal(events.filter(event => event.action?.id === 'tool-1').length, 1);
});
