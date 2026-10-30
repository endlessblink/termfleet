import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createEventLog } from '../bridge/events-db.mjs';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
test('the real paused server observes a late receipt without dispatching or changing retained work', { timeout: 45000 }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-passive-process-'));
  const cfg = path.join(root, 'cfg'), home = path.join(root, 'home'), data = path.join(root, 'data');
  const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, value); return file; };
  const botId = 'aaaaaaaaaaaa', paneId = 'terminal-fixture-worker', sessionId = '11111111-1111-4111-8111-111111111111';
  const bot = write(path.join(cfg, 'bots', botId, 'bot.json'), JSON.stringify({ id: botId, name: 'Private fixture', provider: 'codex', cwd: root,
    sessions: { codex: 'retained-bot-session' }, queued: ['retained queue entry'], inflight: { text: 'uncertain input', resumed: true },
    helperEvents: { retained: { state: 'uncertain', receipt: 'original' } } }));
  const chat = write(path.join(cfg, 'bots', botId, 'chat.jsonl'), JSON.stringify({ role: 'bot', text: '', question: { text: 'Retained real question?', options: ['One', 'Two'] } }) + '\n');
  const ledger = write(path.join(cfg, 'requirements', 'ledger.jsonl'), JSON.stringify({ type: 'fixture_retained', id: 'R-1', status: 'assigned' }) + '\n');
  const uncertain = write(path.join(cfg, 'automatic-operations', 'original.pending.json'), '{"state":"uncertain","id":"original","text":"must not replay"}\n');
  const pause = write(path.join(cfg, 'automatic-actions.paused'), 'fixture pause\n');
  const retained = [bot, chat, ledger, uncertain, pause].map(file => [file, fs.readFileSync(file)]);
  write(path.join(cfg, 'users.json'), JSON.stringify({ users: [{ id: 'fixture-owner', email: 'fixture@example.test' }] }));
  write(path.join(cfg, 'session.key'), 'fixture-key-only');
  const expires = String(Date.now() + 60000), payload = `fixture-owner.${expires}`;
  const cookie = `${payload}.${crypto.createHmac('sha256', 'fixture-key-only').update(payload).digest('hex')}`;
  write(path.join(data, 'terminal-workspace', 'workspace.json'), JSON.stringify({ tabs: [{ id: 'fixture', initialCwd: root, terminals: [{ id: paneId, paneId: 'worker', initialCwd: root }] }] }));
  write(path.join(data, 'terminal-workspace', 'agent-status', `pane-${paneId}.json`), JSON.stringify({ paneId, sessionId, source: 'codex', cwd: root, updatedAt: Date.now(), turn: 'idle' }));
  const transcript = write(path.join(home, '.codex', 'sessions', `rollout-fixture-${sessionId}.jsonl`), JSON.stringify({ type: 'session_meta', payload: { id: sessionId } }) + '\n');
  const store = createEventLog({ file: path.join(cfg, 'data', 'agent_events.db') });
  store.recordActionEvidence({ bot_id: botId, terminal_id: paneId, session_id: sessionId, action_id: 'D-aabbccdd', source_id: 'D-aabbccdd:queued', kind: 'delivery', state: 'queued', request_ids: ['R-1'] });
  store.close();
  const socket = path.join(root, 'daemon.sock'), calls = [];
  const daemon = net.createServer({ allowHalfOpen: true }, connection => {
    let input = ''; connection.on('data', bytes => { input += bytes; });
    connection.on('end', () => {
      const request = JSON.parse(input); calls.push(request);
      connection.end(JSON.stringify(request.type === 'listSessions' ? { sessions: [{ id: paneId, initialCwd: root, scrollbackBytes: 0, pid: null }] } : { error: 'fixture refuses non-inventory calls' }));
    });
  });
  await new Promise(resolve => daemon.listen(socket, resolve));
  const portProbe = net.createServer(); await new Promise(resolve => portProbe.listen(0, '127.0.0.1', resolve));
  const port = portProbe.address().port; await new Promise(resolve => portProbe.close(resolve));
  const effects = path.join(root, 'effects.jsonl');
  const guard = write(path.join(root, 'guard.mjs'), `import fs from 'node:fs';import cp from 'node:child_process';import net from 'node:net';import {syncBuiltinESMExports} from 'node:module';
const log=fs.appendFileSync.bind(fs),deny=name=>(...args)=>{log(${JSON.stringify(effects)},JSON.stringify({name})+'\\n');throw Error('fixture forbidden effect: '+name);};
for(const name of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork'])cp[name]=deny(name);
const privateRoots=${JSON.stringify([path.join(os.homedir(), '.codex'), path.join(os.homedir(), '.claude'), path.join(os.homedir(), '.local/share/terminal-workspace')])};
const isPrivate=value=>{const file=value instanceof URL?value.pathname:String(value);return privateRoots.some(root=>file===root || file.startsWith(root+'/'));};
for(const name of ['readFileSync','readFile','createReadStream','readdirSync','readdir','openSync','open']){const original=fs[name];fs[name]=function(...args){if(isPrivate(args[0]))return deny('host private read')();return original.apply(this,args);};}
for(const name of ['readFile','readdir','open']){const original=fs.promises[name];fs.promises[name]=function(...args){if(isPrivate(args[0]))return deny('host private read')();return original.apply(this,args);};}
const connect=net.Socket.prototype.connect;net.Socket.prototype.connect=function(...args){const target=Array.isArray(args[0])?args[0][0]:args[0];if(target!==${JSON.stringify(socket)} && target?.path!==${JSON.stringify(socket)})return deny('unexpected socket')();return connect.apply(this,args);};
syncBuiltinESMExports();\n`);
  const env = { ...process.env, HOME: home, XDG_DATA_HOME: data, XDG_CONFIG_HOME: path.join(root, 'xdg-config'), XDG_CACHE_HOME: path.join(root, 'cache'), XDG_RUNTIME_DIR: path.join(root, 'runtime'),
    TC_CONFIG_DIR: cfg, TC_PORT: String(port), TC_HOST: '127.0.0.1', TERMFLEET_DAEMON_SOCKET: socket, TERMFLEET_REQ_DIR: path.dirname(ledger),
    // Even an explicitly enabled advisory lane cannot bypass the pause or
    // turn a passive delivery receipt into a provider invocation.
    TC_ENABLE_CONTINUATION_REVIEW: '1', TC_ENABLE_FILE_CONTINUATION: '1' };
  delete env.TC_STARTUP_MAINTENANCE;
  const serverEntry = process.env.TC_TEST_SERVER_ENTRY || path.resolve('termcontrol/bridge/start.mjs');
  const child = spawn(process.execPath, ['--import', guard, serverEntry], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; child.stdout.on('data', bytes => { output += bytes; }); child.stderr.on('data', bytes => { output += bytes; });
  const exited = new Promise(resolve => child.once('exit', resolve));
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM'); await exited; await new Promise(resolve => daemon.close(resolve)); fs.rmSync(root, { recursive: true, force: true }); });
  const read = async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/action-evidence?bot_id=${botId}`, { headers: { cookie: `tc_session=${cookie}` } });
    assert.equal(response.status, 200); return response.json();
  };
  for (let i = 0; !output.includes('TermControl bridge on') && i < 100; i++) { if (child.exitCode !== null) throw Error(output); await delay(25); }
  assert.match(output, /TermControl bridge on/);
  const inventory = await (await fetch(`http://127.0.0.1:${port}/api/panes`, { headers: { cookie: `tc_session=${cookie}` } })).json();
  assert.equal(inventory.daemon, true, JSON.stringify({ inventory, calls, effects: fs.existsSync(effects) ? fs.readFileSync(effects, 'utf8') : '', output }));
  assert.ok(inventory.panes.some(pane => pane.id === paneId && pane.sessionId === sessionId && pane.alive === true), JSON.stringify(inventory));
  const before = await read(); assert.deepEqual(before.events.map(event => event.state), ['queued']);
  fs.appendFileSync(transcript, JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'user_message', message: 'Synthetic worker input [delivery D-aabbccdd]' } }) + '\n');
  let observed;
  for (let i = 0; i < 36; i++) { observed = await read(); if (observed.events.some(event => event.state === 'received')) break; await delay(1000); }
  assert.deepEqual(observed.events.map(event => event.state), ['received', 'queued'], output);
  assert.equal(observed.events[0].result_code, 'delivery_input_recorded');
  assert.ok(calls.some(call => call.type === 'listSessions'), 'actual cadence reached the private daemon');
  assert.deepEqual(calls.filter(call => call.type !== 'listSessions'), [], 'no input or mutation reached the daemon');
  assert.equal(fs.existsSync(effects), false, 'no provider/subprocess or unexpected socket was attempted');
  for (const [file, bytes] of retained) assert.deepEqual(fs.readFileSync(file), bytes, `retained bytes changed: ${path.basename(file)}`);
});
