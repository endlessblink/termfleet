import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createEventLog } from '../bridge/events-db.mjs';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
for (const publish of [false, true]) test(publish ? 'the real server publishes exact owned completion while interrupted polling stays blocked' : 'the real paused server captures a helper completion without dispatching or changing prior work', { timeout: 45000 }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-passive-process-'));
  const cfg = path.join(root, 'cfg'), fixtureProviderRoot = path.join(root, 'provider-fixture'), data = path.join(root, 'data');
  const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, value); return file; };
  const botId = 'aaaaaaaaaaaa', paneId = 'terminal-fixture-worker', sessionId = '11111111-1111-4111-8111-111111111111';
  const bot = write(path.join(cfg, 'bots', botId, 'bot.json'), JSON.stringify({ id: botId, name: 'Private fixture', provider: 'codex', model: 'synthetic-model', cwd: root,
    sessions: { codex: 'retained-bot-session' }, queued: ['retained queue entry'], inflight: { text: 'uncertain input', resumed: true },
    ...(publish ? { generationId: 'exact-parent-generation' } : {}),
    helperEvents: { retained: { state: 'uncertain', receipt: 'original' } } }));
  const chat = write(path.join(cfg, 'bots', botId, 'chat.jsonl'), (publish ? JSON.stringify({ id:'exact-owner',role:'operator',text:'Check and report the result.' })+'\n' : '') + JSON.stringify({ role: 'bot', text: '', question: { text: 'Retained real question?', options: ['One', 'Two'] } }) + '\n');
  const ledger = write(path.join(cfg, 'requirements', 'ledger.jsonl'), JSON.stringify({ type: 'fixture_retained', id: 'R-1', status: 'assigned' }) + '\n');
  const uncertain = write(path.join(cfg, 'automatic-operations', 'original.pending.json'), publish ? JSON.stringify({version:1,id:'original',label:'bot-events',reference:null,at:1}) : '{"state":"uncertain","id":"original","text":"must not replay"}\n');
  const pause = publish ? write(path.join(cfg,'automatic-operations','held.pending.json'), JSON.stringify({version:1,id:'held',label:'held-delivery',reference:null,at:1})) : write(path.join(cfg, 'automatic-actions.paused'), 'fixture pause\n');
  const originalBot = JSON.parse(fs.readFileSync(bot, 'utf8'));
  write(path.join(cfg, 'bots', botId, 'helpers.json'), JSON.stringify([{paneId,at:1,provider:'codex',sessionId,task:'Synthetic passive result',completionEnrollment:{source:'unused',cursor:0}}]));
  const originalChat=fs.readFileSync(chat,'utf8');
  const retained = [ledger, uncertain, pause].map(file => [file, fs.readFileSync(file)]);
  write(path.join(cfg, 'users.json'), JSON.stringify({ users: [{ id: 'fixture-owner', email: 'fixture@example.test' }] }));
  write(path.join(cfg, 'session.key'), 'fixture-key-only');
  const expires = String(Date.now() + 60000), payload = `fixture-owner.${expires}`;
  const cookie = `${payload}.${crypto.createHmac('sha256', 'fixture-key-only').update(payload).digest('hex')}`;
  write(path.join(data, 'terminal-workspace', 'workspace.json'), JSON.stringify({ tabs: [{ id: 'fixture', initialCwd: root, terminals: [{ id: paneId, paneId: 'worker', initialCwd: root }] }] }));
  write(path.join(data, 'terminal-workspace', 'agent-status', `pane-${paneId}.json`), JSON.stringify({ paneId, sessionId, source: 'codex', cwd: root, updatedAt: Date.now(), turn: 'idle' }));
  const transcript = write(path.join(fixtureProviderRoot, 'codex-sessions', `rollout-fixture-${sessionId}.jsonl`), JSON.stringify({ type: 'session_meta', payload: { id: sessionId } }) + '\n');
  const lifecycleStat = fs.statSync(transcript);
  const helpersFile = path.join(cfg,'bots',botId,'helpers.json');
  const helpers = JSON.parse(fs.readFileSync(helpersFile,'utf8'));
  helpers[0].completionEnrollment = {source: `${lifecycleStat.dev}:${lifecycleStat.ino}`, cursor: fs.statSync(transcript).size};
  fs.writeFileSync(helpersFile,JSON.stringify(helpers));
  const store = createEventLog({ file: path.join(cfg, 'data', 'agent_events.db') });
  store.recordActionEvidence({ bot_id: botId, terminal_id: paneId, session_id: sessionId, action_id: 'D-aabbccdd', source_id: 'D-aabbccdd:queued', kind: 'delivery', state: 'queued', request_ids: ['R-1'] });
  store.close();
  const socket = path.join(root, 'daemon.sock'), calls = [], daemonObservations = [];
  const daemon = net.createServer({ allowHalfOpen: true }, connection => {
    let input = '', requestType = null;
    connection.on('data', bytes => { input += bytes; });
    connection.on('error', error => { daemonObservations.push({ kind: 'connection-error', code: error.code, requestType }); });
    connection.on('end', () => {
      let request;try{request=JSON.parse(input);}catch{daemonObservations.push({kind:'invalid-request'});connection.end(JSON.stringify({error:'fixture refuses malformed request'}));return;}
      requestType=request.type;calls.push(request);daemonObservations.push({kind:'request',requestType});
      const allowed=requestType==='listSessions';
      if(!allowed)daemonObservations.push({kind:'refused',requestType});
      connection.end(JSON.stringify(allowed ? { sessions: [{ id: paneId, initialCwd: root, scrollbackBytes: 0, pid: null }] } : { error: 'fixture refuses non-inventory calls' }));
    });
  });
  await new Promise(resolve => daemon.listen(socket, resolve));
  const portProbe = net.createServer(); await new Promise(resolve => portProbe.listen(0, '127.0.0.1', resolve));
  const port = portProbe.address().port; await new Promise(resolve => portProbe.close(resolve));
  const effects = path.join(root, 'effects.jsonl');
  const serverEntry = process.env.TC_TEST_SERVER_ENTRY || path.resolve('termcontrol/bridge/start.mjs');
  const pathsModule = pathToFileURL(path.join(path.dirname(serverEntry), 'paths.mjs')).href;
  const guard = write(path.join(root, 'guard.mjs'), `import {PATHS} from ${JSON.stringify(pathsModule)};import fs from 'node:fs';import cp from 'node:child_process';import net from 'node:net';import {syncBuiltinESMExports} from 'node:module';
const log=fs.appendFileSync.bind(fs),deny=name=>(...args)=>{log(${JSON.stringify(effects)},JSON.stringify({name,stack:new Error().stack.split('\\n').slice(2,7)})+'\\n');throw Error('fixture forbidden effect: '+name);};
for(const name of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork'])cp[name]=deny(name);
const privateRoots=${JSON.stringify([path.join(os.homedir(), '.codex'), path.join(os.homedir(), '.claude'), path.join(os.homedir(), '.local/share/terminal-workspace')])};
const isPrivate=value=>{const file=value instanceof URL?value.pathname:String(value);return privateRoots.some(root=>file===root || file.startsWith(root+'/'));};
for(const name of ['readFileSync','readFile','createReadStream','readdirSync','readdir','openSync','open']){const original=fs[name];fs[name]=function(...args){if(isPrivate(args[0]))return deny('host private read')();return original.apply(this,args);};}
for(const name of ['readFile','readdir','open']){const original=fs.promises[name];fs.promises[name]=function(...args){if(isPrivate(args[0]))return deny('host private read')();return original.apply(this,args);};}
const connect=net.Socket.prototype.connect;net.Socket.prototype.connect=function(...args){const target=Array.isArray(args[0])?args[0][0]:args[0];if(target!==${JSON.stringify(socket)} && target?.path!==${JSON.stringify(socket)})return deny('unexpected socket')();return connect.apply(this,args);};
syncBuiltinESMExports();
PATHS.codexSessions=${JSON.stringify(path.join(fixtureProviderRoot,'codex-sessions'))};\n`);
  const env = { ...process.env, TC_CLAUDE_PROJECTS_DIR: path.join(fixtureProviderRoot, 'claude-projects'), XDG_DATA_HOME: data, XDG_CONFIG_HOME: path.join(root, 'xdg-config'), XDG_CACHE_HOME: path.join(root, 'cache'), XDG_RUNTIME_DIR: path.join(root, 'runtime'),
    TC_CONFIG_DIR: cfg, TC_PORT: String(port), TC_HOST: '127.0.0.1', TERMFLEET_DAEMON_SOCKET: socket, TERMFLEET_REQ_DIR: path.dirname(ledger),
    // Even an explicitly enabled advisory lane cannot bypass the pause or
    // turn a passive delivery receipt into a provider invocation.
    TC_ENABLE_CONTINUATION_REVIEW: '1', TC_ENABLE_FILE_CONTINUATION: '1' };
  delete env.TC_STARTUP_MAINTENANCE;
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
  fs.appendFileSync(transcript, ['task_started','task_complete'].map(type=>JSON.stringify({timestamp:new Date().toISOString(),type:'event_msg',payload:{type,turn_id:'passive-turn',last_agent_message:'Exact synthetic result'}})).join('\n')+'\n');
  let saved;
  for(let i=0;i<36;i++){
    saved=JSON.parse(fs.readFileSync(bot,'utf8'));
    const event=Object.values(saved.helperEvents||{}).find(event=>event.identity?.turnId==='passive-turn');
    const rows=fs.readFileSync(chat,'utf8').slice(originalChat.length).split('\n').filter(Boolean);
    if(event && rows.some(row=>{try{return Boolean(JSON.parse(row)[publish?'helperCompletionId':'helperEventId']);}catch{return false;}}))break;
    await delay(1000);
  }
  const event=Object.values(saved.helperEvents||{}).find(event=>event.identity?.turnId==='passive-turn');
  assert.equal(event?.state,'observed',JSON.stringify({saved,output}));
  assert.match(event.text,/Exact synthetic result/);
  assert.ok(fs.readFileSync(chat,'utf8').startsWith(originalChat));
  const appended=fs.readFileSync(chat,'utf8').slice(originalChat.length).split('\n').filter(Boolean).map(JSON.parse);
  if (!publish) assert.ok(appended.length>0 && appended.every(row=>row.role==='event' && row.helperEventId));
  else {
    const finished=appended.filter(row=>row.system==='finished');
    assert.equal(finished.length,1,JSON.stringify({reason:'exact durable finish must reach the chat despite a retained polling operation',event,enrollments:saved.helperEnrollments,generation:saved.generationId,appended,output}));
    assert.equal(finished[0].helperCompletionId, Object.keys(saved.helperEvents).find(id=>saved.helperEvents[id]===event));
    assert.equal(finished[0].text,'Agent · turn ended; result unverified.');
    assert.ok(appended.every(row=>row.role==='event' && (row.helperEventId || row.helperCompletionId)));
    const status=await read();assert.equal(status.runtime.automatic_actions.paused,true);
  }
  assert.deepEqual(saved.queued,originalBot.queued);assert.deepEqual(saved.inflight,originalBot.inflight);assert.deepEqual(saved.helperEvents.retained,originalBot.helperEvents.retained);
  assert.ok(calls.some(call => call.type === 'listSessions'), 'actual cadence reached the private daemon');
  assert.deepEqual(calls.filter(call => call.type !== 'listSessions'), [], 'no input or mutation reached the daemon');
  assert.deepEqual(daemonObservations.filter(row=>['invalid-request','refused'].includes(row.kind)),[], 'every unexpected daemon request is observed and refused');
  assert.ok(daemonObservations.filter(row=>row.kind==='connection-error').every(row=>['EPIPE','ECONNRESET'].includes(row.code)&&row.requestType==='listSessions'),JSON.stringify(daemonObservations));
  assert.equal(fs.existsSync(effects), false, `no provider/subprocess or unexpected socket was attempted: ${fs.existsSync(effects) ? fs.readFileSync(effects, 'utf8') : ''}`);
  for (const [file, bytes] of retained) assert.deepEqual(fs.readFileSync(file), bytes, `retained bytes changed: ${path.basename(file)}`);
});
