// Q.51 G (17 Dec 2026): in a Claude or Codex chat, "!command" runs in the agent's own shell mode, and the recorded
// command and its output read cleanly on the phone (his "!command", then one code block), never as raw tags.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { once } from 'node:events';
import { isBangCommand, shellTurns, fence } from '../app/bang-command.mjs';

test('what counts as a "!" command', () => {
  assert.equal(isBangCommand('!ls -la'), true);
  assert.equal(isBangCommand('! git status'), true);
  assert.equal(isBangCommand('!'), false);
  assert.equal(isBangCommand('!!'), false);
  assert.equal(isBangCommand('hello!'), false);
  assert.equal(isBangCommand('!ls\nmore'), false);
});

test('one recorded turn with input and output becomes his command and one code block', () => {
  const at = '2026-12-17T10:00:00Z';
  const [mine, result, ...rest] = shellTurns([{ kind: 'user', at, text: '<bash-input>git status</bash-input><bash-stdout>On branch main\nnothing to commit</bash-stdout><bash-stderr></bash-stderr>' }]);
  assert.equal(rest.length, 0);
  assert.deepEqual([mine.kind, mine.text], ['user', '!git status']);
  assert.equal(result.kind, 'assistant');
  assert.equal(result.text, '```\nOn branch main\nnothing to commit\n```');
});

test('input and output recorded as two turns, an error, and no output', () => {
  const events = shellTurns([
    { kind: 'user', text: '<bash-input>ls nope</bash-input>' },
    { kind: 'user', text: '<bash-stdout></bash-stdout><bash-stderr>ls: cannot access nope</bash-stderr>' },
    { kind: 'user', text: '<bash-input>true</bash-input><bash-stdout></bash-stdout>' },
  ]);
  assert.deepEqual(events.map((e) => [e.kind, e.text]), [
    ['user', '!ls nope'],
    ['assistant', '```\nls: cannot access nope\n```'],
    ['user', '!true'],
    ['assistant', '```\n(אין פלט)\n```'],
  ]);
});

test('ordinary messages and output holding backticks stay safe', () => {
  const plain = { kind: 'user', text: 'please run <bash-input> later' };
  assert.deepEqual(shellTurns([plain]), [plain]);
  assert.equal(fence('a ``` b'), '````\na ``` b\n````');
});

test('the chat feeds its events through the "!" reader', () => {
  const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(html, /const visibleEvents = shellTurns\(d\.events/);
});

test('"!command" to an agent types "!" alone first, then the command, then Enter', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bang-send-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const socketPath = path.join(root, 'daemon.sock'), id = 'terminal-bang-fixture';
  const previous = { TC_CONFIG_DIR: process.env.TC_CONFIG_DIR, TERMFLEET_DAEMON_SOCKET: process.env.TERMFLEET_DAEMON_SOCKET, XDG_DATA_HOME: process.env.XDG_DATA_HOME };
  Object.assign(process.env, { TC_CONFIG_DIR: root, TERMFLEET_DAEMON_SOCKET: socketPath, XDG_DATA_HOME: path.join(root, 'data') });
  t.after(() => { for (const [k, v] of Object.entries(previous)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  const writes = [];
  const server = net.createServer({ allowHalfOpen: true }, (socket) => {
    let wire = ''; socket.on('data', (d) => wire += d); socket.on('end', () => {
      const req = JSON.parse(wire);
      const result = req.type === 'listSessions' ? { sessions: [{ id, scrollbackBytes: 0 }] } : req.type === 'writeAgentSession' ? (writes.push(req.data), { ok: true }) : { data: '' };
      socket.end(JSON.stringify(result));
    });
  });
  server.listen(socketPath); await once(server, 'listening'); t.after(() => server.close());
  const { sendToPane } = await import('../bridge/send.mjs');
  const pane = (provider) => ({ id, provider, turn: 'idle', sessionId: 'fixture-session', runtimeRunId: 'fixture-run',
    providerPresence: { state: 'running', provider, sessionId: 'fixture-session', runtimeRunId: 'fixture-run', rootPid: 20, rootStartTime: '100', pid: 21, startTime: '101' } });

  await sendToPane(pane('codex'), '!git status');
  assert.deepEqual(writes, ['!', 'git status', '\r']);

  writes.length = 0;
  await sendToPane(pane('codex'), 'hello!');
  assert.deepEqual(writes, ['hello!', '\r'], 'an ordinary message is typed as before');
});
