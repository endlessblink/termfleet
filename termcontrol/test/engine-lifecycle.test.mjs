import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { CodexEngines } from '../bridge/codex-engine.mjs';

const tick = () => new Promise(resolve => setImmediate(resolve));
async function settled() { for (let n = 0; n < 8; n++) await tick(); }
async function bounded(promise) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Engine lifecycle test exceeded its one-second bound')), 1000); })]); }
  finally { clearTimeout(timer); }
}

// A deterministic transport, not a provider or a process. It can hold initialization
// and lose a start receipt independently of durable turn results.
function harness(t, { holdFirstInit = false, holdInitAt = 0, complete = false, lostAck = false, max = 4 } = {}) {
  const processes = [], requests = [], handles = [];
  const spawnImpl = () => {
    const process = new EventEmitter();
    process.stdout = new PassThrough(); process.stderr = new PassThrough();
    process.stopped = false;
    process.send = message => { if (!process.stopped) process.stdout.write(`${JSON.stringify(message)}\n`); };
    process.reply = (request, result) => process.send({ id: request.id, result });
    process.kill = () => {
      if (process.stopped) return false;
      process.stopped = true;
      queueMicrotask(() => { process.stdout.end(); process.stderr.end(); process.emit('close', null, 'SIGTERM'); });
      return true;
    };
    process.crash = () => {
      if (process.stopped) return;
      process.stopped = true;
      process.stdout.end(); process.stderr.end(); process.emit('close', 1, null);
    };
    processes.push(process);
    process.stdin = new Writable({ write(chunk, _encoding, callback) {
      const request = JSON.parse(String(chunk));
      requests.push({ process, ...request });
      if (request.method === 'initialize') {
        process.initialize = () => process.reply(request, { userAgent: 'fake' });
        if (!(holdFirstInit && processes.length === 1) && processes.length !== holdInitAt) process.initialize();
      } else if (request.method === 'thread/resume') process.reply(request, { thread: { id: request.params.threadId } });
      else if (request.method === 'turn/start') {
        const { threadId, clientUserMessageId } = request.params;
        const id = `turn-${requests.filter(row => row.method === 'turn/start').length}`;
        process.turn = { id, status: 'completed', itemsView: 'full', items: [
          { id: `${id}-user`, type: 'userMessage', clientId: clientUserMessageId, content: request.params.input },
          { id: `${id}-answer`, type: 'agentMessage', text: 'The original result.' },
        ] };
        process.finish = () => process.send({ method: 'turn/completed', params: { threadId, turn: process.turn } });
        if (!lostAck) process.reply(request, { turn: { id, status: 'inProgress', items: [] } });
        if (complete || lostAck) process.send({ method: 'turn/completed', params: { threadId, turn: lostAck ? { id, status: 'completed', items: [] } : process.turn } });
      } else if (request.method === 'thread/turns/list') process.reply(request, { data: process.turn ? [process.turn] : [], nextCursor: null });
      else if (request.method === 'turn/interrupt') {
        process.reply(request, {});
        process.send({ method: 'turn/completed', params: { threadId: request.params.threadId, turn: { id: request.params.turnId, status: 'interrupted', items: [] } } });
      }
      callback();
    } });
    return process;
  };
  const engines = new CodexEngines({ spawnImpl, max, startMs: 300, resumeMs: 300, turnStartMs: 20 });
  const launch = (bot = 'bot', prompt = 'request') => {
    const child = engines.turn(bot, { bin: 'in-memory-provider', args: ['app-server'], cwd: '/tmp', env: {}, threadId: `thread-${bot}`, prompt });
    const events = []; let text = '';
    child.stdout.on('data', chunk => { text += chunk; });
    child.stderr.resume();
    const done = new Promise(resolve => child.once('close', (code, signal) => {
      for (const line of text.trim().split('\n').filter(Boolean)) events.push(JSON.parse(line));
      resolve({ code, signal, events });
    }));
    const handle = { child, done, events }; handles.push(handle); return handle;
  };
  t.after(async () => {
    for (const handle of handles) handle.child.kill('SIGKILL');
    engines.stopAll();
    for (const process of processes) process.kill();
    await settled();
  });
  return { engines, launch, processes, requests, starts: () => requests.filter(row => row.method === 'turn/start') };
}

test('stopAll cancels queued work instead of starting a replacement engine', { timeout: 3000 }, async t => {
  const f = harness(t);
  const first = f.launch();
  await settled();
  assert.equal(f.starts().length, 1);
  const second = f.launch('bot', 'queued');
  f.engines.stopAll();
  await settled();
  assert.equal(f.processes.length, 1, 'shutdown cannot open a replacement process for queued work');
  assert.equal(f.starts().length, 1, 'queued work must not be submitted after shutdown');
  await bounded(Promise.all([first.done, second.done]));
});

test('stopAll during initialization also cancels the waiting request', { timeout: 3000 }, async t => {
  const f = harness(t, { holdFirstInit: true });
  const first = f.launch();
  await settled();
  assert.equal(f.processes.length, 1);
  const second = f.launch('bot', 'queued');
  f.engines.stopAll();
  await settled();
  assert.equal(f.processes.length, 1, 'an unfinished initialize must not resurrect its queued follower');
  assert.equal(f.starts().length, 0);
  await bounded(Promise.all([first.done, second.done]));
});

test('capacity pressure does not evict an engine that is still initializing', { timeout: 3000 }, async t => {
  const f = harness(t, { holdFirstInit: true, complete: true, max: 1 });
  const first = f.launch('first');
  await settled();
  f.launch('second');
  await settled();
  assert.equal(f.processes[0].stopped, false, 'initializing work owns its engine reservation');
  assert.equal(f.processes.length, 1, 'capacity remains bounded while initialization owns the slot');
  f.processes[0].initialize();
  const result = await bounded(first.done);
  assert.equal(result.code, 0);
  assert.equal(result.events.find(event => event.item?.type === 'agent_message')?.item.text, 'The original result.');
});

test('lost start receipt plus an early empty completion recovers the full saved result', { timeout: 3000 }, async t => {
  const f = harness(t, { lostAck: true });
  const result = await bounded(f.launch().done);
  assert.equal(f.starts().length, 1);
  assert.equal(result.code, 0);
  assert.deepEqual(result.events.filter(event => event.item?.type === 'agent_message').map(event => event.item.text), ['The original result.']);
  assert.equal(result.events.filter(event => event.type === 'turn.completed').length, 1);
});

test('stopAll before scheduled crash recovery cannot open a replacement engine', { timeout: 3000 }, async t => {
  const f = harness(t);
  const running = f.launch();
  await settled();
  assert.equal(f.starts().length, 1);
  f.processes[0].crash();
  // Engine.onGone scheduled recovery, but its microtask has not started yet.
  f.engines.stopAll();
  await settled();
  assert.equal(f.processes.length, 1, 'recovery must observe shutdown before opening another process');
  await bounded(running.done);
  assert.equal(f.starts().length, 1);
});

test('cancelling while crash recovery initializes releases the slot safely for the next request', { timeout: 3000 }, async t => {
  const f = harness(t, { holdInitAt: 2 });
  const first = f.launch('bot', 'request-a');
  await settled();
  f.processes[0].crash();
  await settled();
  assert.equal(f.processes.length, 2, 'replacement is waiting for initialize');
  assert.equal(f.processes[1].stopped, false);
  first.child.kill('SIGTERM');
  const second = f.launch('bot', 'request-b');
  await settled();
  const cancelled = await bounded(first.done);
  assert.notEqual(cancelled.code, 0, 'the cancelled request must not report successful work');
  assert.equal(f.starts().length, 2, 'only original A and new B may be submitted');
  assert.equal(f.starts()[1].params.input[0].text, 'request-b');
  const active = f.processes.findLast(process => !process.stopped);
  assert.ok(active, 'queued B retains its own live engine');
  active.finish();
  const result = await bounded(second.done);
  assert.equal(result.code, 0);
  assert.deepEqual(result.events.filter(event => event.item?.type === 'agent_message').map(event => event.item.text), ['The original result.']);
});
