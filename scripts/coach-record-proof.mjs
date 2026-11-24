#!/usr/bin/env node
// Slice 1 private proof: the real bridge, on a COPY of health-coach's data, with fake providers and no network.
// Usage: node scripts/coach-record-proof.mjs <copy>   where <copy> holds bot/ ledger.jsonl owner-words.jsonl routines.json
// Never reads or writes live data. Proves the mechanics only; it does not prove a real model or a real chat.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const copy = fs.realpathSync(process.argv[2]);
if (!process.env.COACH_PROOF_INSIDE) {
  // No network, private /tmp, everything else read-only: a mistake here cannot reach the live bridge or a provider.
  const node = fs.realpathSync(process.execPath);
  const r = spawnSync('/usr/bin/bwrap', ['--die-with-parent', '--unshare-net', '--unshare-pid', '--ro-bind', '/', '/', '--tmpfs', '/tmp', '--tmpfs', '/run', '--dev', '/dev', '--proc', '/proc',
    '--chdir', repo, '--clearenv', '--setenv', 'PATH', `${path.dirname(node)}:/usr/bin:/bin`, '--setenv', 'HOME', '/tmp/home', '--setenv', 'COACH_PROOF_INSIDE', '1', node, fileURLToPath(import.meta.url), copy], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
const { privateBridgeEnvironment } = await import('./lib/private-bridge-environment.mjs');
const { recordHelperClosure, hasVerifiedHelperClosure } = await import('./lib/helper-close-disposition.mjs');
const { updateBotState } = await import('../termcontrol/bridge/bot-stores.mjs');
const { call } = await import('../termcontrol/core/client.mjs');
const { report } = await import('../termcontrol/core/report.mjs');
const id = '92e6640f5c55', root = '/tmp/p', config = `${root}/config`, req = `${root}/req`, trial = `${root}/trial`, bin = `${root}/bin`, home = `${root}/home`;
for (const d of [root, config, req, trial, bin, home]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
const folder = `${config}/bots/${id}`;
fs.cpSync(`${copy}/bot`, folder, { recursive: true });
fs.copyFileSync(`${copy}/ledger.jsonl`, `${req}/ledger.jsonl`);
fs.copyFileSync(`${copy}/owner-words.jsonl`, `${config}/owner-words.jsonl`);
const allRoutines = JSON.parse(fs.readFileSync(`${copy}/routines.json`, 'utf8'));
allRoutines.routines = (allRoutines.routines || []).filter(r => r.pane === `bot:${id}`).map(r => ({ ...r, enabled: false })); // the copy never fires a schedule
fs.writeFileSync(`${config}/routines.json`, JSON.stringify(allRoutines));
fs.writeFileSync(`${config}/bots/provider-state.json`, JSON.stringify({ version: 1, bots: {} }));
const step = (name, ok, detail) => { if (!ok) throw Error(`FAILED: ${name} ${detail === undefined ? '' : JSON.stringify(detail).slice(0, 900)}`); console.log(`ok   ${name}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, fn, ms = 60000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(50); } throw Error(`TIMED OUT: ${what}`); };
const provider = `#!/usr/bin/env node
const fs=require('node:fs');(async()=>{let input='';for await(const part of process.stdin)input+=part;const p=JSON.parse(input);
fs.appendFileSync('${root}/launches',JSON.stringify({role:p.role,args:process.argv.slice(2),text:p.context.trigger.payload.text||'',wake:!!p.context.trigger.payload.wakeFor})+'\\n');
const event=(kind,body={})=>console.log(JSON.stringify({type:'assistant',message:{content:[{type:'text',text:JSON.stringify({protocol:'tc-run/1',...p.identity,kind,...body})}]}}));
event('received');const t=p.context.trigger.payload.text||'';
if(p.role==='helper'){event('progress',{text:'Checking',step:1,total:1});if(/HANG/.test(t))return setInterval(()=>{},1000);event('result',{text:'Plan checked by helper',proof:{type:'test',evidence:'private receipt',acceptance:'checked',build:'private-1'}});}
else if(p.context.trigger.payload.wakeFor)event('result',{decision:{reply:'The helper finished: plan checked.'}});
else if(/helper/i.test(t))event('result',{decision:{helper:{task:/HANG/.test(t)?'HANG task':'check plan',acceptance:'checked',build:'private-1'}}});
else event('result',{decision:{reply:'Answer to: '+t}});})();`;
for (const name of ['claude', 'codex']) fs.writeFileSync(`${bin}/${name}`, provider, { mode: 0o700 });
fs.writeFileSync(`${trial}/runtime.json`, JSON.stringify({ version: 1, bot: id, cwd: home, provider: 'claude', model: 'sonnet', helpers: 16, historySnapshot: createHash('sha256').update('seed').digest('hex') }));
fs.writeFileSync(`${trial}/history-boundary.json`, JSON.stringify({ version: 1, snapshot: createHash('sha256').update('seed').digest('hex'), digest: createHash('sha256').update('seed-digest').digest('hex'), audit: [] }));
const listener = net.createServer(); await new Promise(r => listener.listen(0, '127.0.0.1', r)); const port = listener.address().port; await new Promise(r => listener.close(r));
const env = { ...privateBridgeEnvironment(root, { port, config, trial, req, bin, home }), TC_NEW_BASE_BOTS: '', TC_CLAUDE_BIN: `${bin}/claude`, TC_CODEX_BIN: `${bin}/codex` };
let bridge, out = '';
const base = `http://127.0.0.1:${port}`;
async function startBridge() {
  bridge = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] });
  bridge.stdout.on('data', d => { out += d; }); bridge.stderr.on('data', d => { out += d; });
  await until('bridge up', async () => { if (bridge.exitCode !== null) throw Error('bridge exited: ' + out.slice(-800)); try { await fetch(`${base}/login`); return true; } catch { return false; } });
}
async function stopBridge() { const gone = new Promise(r => bridge.once('close', r)); bridge.kill('SIGTERM'); await Promise.race([gone, sleep(20000).then(() => { throw Error('bridge did not stop'); })]); }
process.env.TC_CONFIG_DIR = config;
const { createAccount, verify: verifyAccount, mintSession } = await import('../termcontrol/bridge/accounts.mjs');
createAccount('owner@example.test', 'fixture-only-password');
const cookie = `tc_session=${mintSession(verifyAccount('owner@example.test', 'fixture-only-password')).value}`;
const http = async (method, url, body) => { const r = await fetch(base + url, { method, headers: { cookie, origin: base, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const api = (method, url, body) => http(method, `/api/trial-chat${url}`, body);
const view = async () => (await api('GET', '/view?limit=100')).body.view;
const say = async text => { const mid = randomUUID(); const t0 = Date.now(); const r = await api('POST', '/message', { id: mid, text, pictures: [] }); step(`message accepted: "${text}" (${Date.now() - t0} ms)`, r.status === 200, r); return { id: mid, t0 }; };
const launches = () => { try { return fs.readFileSync(`${root}/launches`, 'utf8').trim().split('\n').map(l => JSON.parse(l)); } catch { return []; } };
const oldFiles = () => Object.fromEntries(['chat.jsonl', 'actions.jsonl', 'helpers.json', 'memory.json', 'prompts.jsonl'].filter(f => fs.existsSync(`${folder}/${f}`)).map(f => [f, createHash('sha256').update(fs.readFileSync(`${folder}/${f}`)).digest('hex')]));
try {
  await startBridge();
  const before = await api('GET', '/switch');
  console.log('     unmodified copy:', JSON.stringify({ mode: before.body.mode, canStart: before.body.canStart, reasons: before.body.reasons.map(r => r.slice(0, 80)) }));
  step('old chat and its list row are there before', (await http('GET', '/api/bots')).body.bots.some(b => b.id === id && !b.trial));
  step('without approval the move refuses', (await api('POST', '/switch', { action: 'on' })).status === 409);
  await stopBridge();
  // Only in this copy: settle what the live chat must settle for real before a move.
  const settled = { queue: 0, events: 0, helpers: 0 };
  updateBotState(folder, bot => { settled.queue = bot.queued?.length || 0; delete bot.queued; for (const e of Object.values(bot.helperEvents || {})) if (e.state === 'pending') { e.state = 'observed'; settled.events++; } return bot; });
  for (const h of JSON.parse(fs.readFileSync(`${folder}/helpers.json`, 'utf8'))) if (!h.followed && !hasVerifiedHelperClosure(folder, h)) { if (recordHelperClosure(folder, h, { version: 1, paneId: h.paneId, daemonAbsent: true, closedAt: Date.now(), requestId: randomUUID() })) settled.helpers++; }
  console.log('     settled in the copy only:', JSON.stringify(settled));
  fs.writeFileSync(`${config}/new-base-approved.json`, JSON.stringify({ approvedAt: new Date().toISOString(), screen: 'private-proof', bots: [id] }));
  await startBridge();
  const ready = await api('GET', '/switch'); step('settled copy is ready', ready.body.canStart, ready.body.reasons?.map(r => r.slice(0, 200)));
  const beforeBytes = oldFiles(), oldList = (await http('GET', '/api/bots')).body.bots.length;
  const t = Date.now(); const on = await api('POST', '/switch', { action: 'on' });
  step(`switch on (${Date.now() - t} ms)`, on.status === 200 && on.body.enabled, on);
  const record = JSON.parse(fs.readFileSync(`${trial}/switch.json`, 'utf8')).recordDirectory;
  const verified = JSON.parse(fs.readFileSync(`${record}/history-verified.json`, 'utf8')).counts;
  console.log('     imported, checked item by item:', JSON.stringify({ items: verified.items, openRequests: verified.openRequests, attachments: verified.storedAttachments }));
  step('every bot is still in the list', (await http('GET', '/api/bots')).body.bots.length === oldList);
  const owner = JSON.parse(fs.readFileSync(`${record}/config.json`, 'utf8')).sources.find(s => s.role === 'owner');

  const hello = await say('hello');
  const answer = await until('reply', async () => (await view()).entries.find(e => e.kind === 'bot-answer' && e.payload.inReplyTo === hello.id && e.state === 'closed'));
  step(`bot turn answers in the record (${Date.now() - hello.t0} ms end to end)`, answer.payload.text === 'Answer to: hello');

  const help = await say('please use a helper');
  const told = await until('helper result reaches chat', async () => (await view()).entries.find(e => e.kind === 'bot-answer' && /helper finished/.test(e.payload.text)));
  const task = (await view()).entries.filter(e => e.kind === 'agent-hand-off').at(-1);
  step(`one helper ran and its result reached the chat once (${Date.now() - help.t0} ms)`, (await view()).entries.filter(e => e.kind === 'bot-answer' && /helper finished/.test(e.payload.text)).length === 1 && !!told && launches().filter(l => l.role === 'helper').length === 1);
  console.log(`     helper result state with the live wiring: ${task.state}${task.state === 'finished-proven' ? '' : '  (NOT proven: the bridge gives the runner no proof checker)'}`);
  console.log('     model command used:', JSON.stringify(launches()[0].args));

  await say('helper HANG');
  await until('hanging helper', () => launches().filter(l => l.role === 'helper').length === 2);
  const waiting = await say('queued words');
  const t1 = Date.now(); const stopped = await api('POST', '/stop', {});
  step(`Stop returns after the helper process is gone (${Date.now() - t1} ms)`, stopped.status === 200 && spawnSync('pgrep', ['-f', `${bin}/claude`]).status === 1);
  const held = await view(); step('queued message is held, chat says stopped', held.stopped && held.entries.find(e => e.id === waiting.id).state === 'held-after-stop');
  const count = launches().length; await sleep(1500); step('nothing starts by itself after Stop', launches().length === count);

  await stopBridge(); await startBridge();
  const after = await api('GET', '/switch'); step('bridge restart after Stop: chat reopens, still stopped', after.body.enabled && (await view()).stopped, after.body);
  step('restart started no work', launches().length === count);
  const again = await say('carry on');
  await until('answer after Stop', async () => (await view()).entries.find(e => e.kind === 'bot-answer' && e.payload.inReplyTo === again.id && e.state === 'closed'));
  step('his next message continues the chat; held message stays held', (await view()).entries.find(e => e.id === waiting.id).state === 'held-after-stop');

  // A report sent while the whole bridge and its record are down.
  const bot = JSON.parse(fs.readFileSync(`${record}/config.json`, 'utf8')).sources.find(s => s.role === 'bot');
  const all = async () => { let b, rows = []; do { const r = await call(record, owner.token, 'GET', `/view?limit=500${b ? `&before=${b}` : ''}`); rows = [...r.body.entries, ...rows]; b = r.body.entries.length === 500 ? r.body.nextBefore : null; } while (b); return rows; };
  await until('turn settled', async () => (await all()).find(e => e.id === again.id)?.state === 'closed'); await sleep(500); // the report takes the bot's next number
  const rows = await all(); const sequence = Math.max(...rows.filter(e => e.source === bot.id).map(e => e.sequence)) + 1;
  await stopBridge();
  const envelope = { protocol: 1, id: randomUUID(), source: bot.id, token: bot.token, conversation: bot.conversation, run: bot.run, sequence, created: new Date().toISOString(), action: 'message', payload: { text: 'REPORT DURING OUTAGE' }, relatesTo: null, expected: null, recipient: owner.sender };
  await report(`${record}/inbox`, envelope); await report(`${record}/inbox`, envelope); // a retry of the same report
  await startBridge();
  console.log('     inbox after restart:', JSON.stringify(fs.readdirSync(`${record}/inbox`)));
  const landed = await until('outage report', async () => { const n = (await all().catch(() => [])).filter(e => e.payload.text === 'REPORT DURING OUTAGE'); return n.length ? n : null; });
  await report(`${record}/inbox`, envelope); await sleep(800);
  step('a report sent during the outage lands exactly once (and a late retry adds nothing)', landed.length === 1 && (await all()).filter(e => e.payload.text === 'REPORT DURING OUTAGE').length === 1);
  // The bridge dies outright (power loss, out of memory) in the middle of a helper.
  const hung = launches().length; await say('helper HANG');
  await until('second hanging helper', () => launches().slice(hung).some(l => l.role === 'helper'));
  const died = new Promise(r => bridge.once('close', r)); bridge.kill('SIGKILL'); await Promise.race([died, sleep(3000)]);
  await startBridge();
  const revived = await api('GET', '/switch'); step('after a hard kill the chat reopens by itself', revived.body.enabled, revived.body);
  step('the orphaned helper is gone', await until('orphan gone', () => spawnSync('pgrep', ['-f', `${bin}/claude`]).status === 1));
  const alive = await say('are you there');
  await until('answer after the hard kill', async () => (await view()).entries.find(e => e.kind === 'bot-answer' && e.payload.inReplyTo === alive.id && e.state === 'closed'));
  step('it answers again and the interrupted helper is held, not repeated', (await view()).entries.filter(e => e.kind === 'agent-hand-off').at(-1).state === 'failed' && launches().slice(hung).filter(l => l.role === 'helper').length === 1);
  const spent = launches().length;
  const t2 = Date.now(); const off = await api('POST', '/switch', { action: 'off' });
  step(`switch off returns the old chat (${Date.now() - t2} ms)`, off.status === 200 && off.body.mode === 'off', off);
  const back = oldFiles(); const changed = Object.keys(beforeBytes).filter(f => back[f] !== beforeBytes[f]);
  console.log('     old files changed by the round trip:', JSON.stringify(changed));
  const oldChat = fs.readFileSync(`${folder}/chat.jsonl`, 'utf8').trimEnd().split('\n'), source = fs.readFileSync(`${copy}/bot/chat.jsonl`, 'utf8').trimEnd().split('\n');
  step('every old chat line is still there, unchanged', source.every((line, i) => oldChat[i] === line));
  console.log('     lines the move added to the old chat:', JSON.stringify(oldChat.slice(source.length).map(l => { const r = JSON.parse(l); return `${r.role}: ${String(r.text).slice(0, 90)}`; })));
  console.log('     new-chat messages carried back into the old chat after undo:', oldChat.slice(source.length).some(l => /carry on/.test(l)) ? 'yes' : 'NO');
  step('old row is back and normal', (await http('GET', '/api/bots')).body.bots.some(b => b.id === id && !b.trial));
  step('undo launched nothing', launches().length === spent);
  console.log('PROOF PASSED (stand-in providers, copied data; not a real chat)');
} catch (error) { console.error(String(error.stack || error).slice(0, 1500)); console.error('bridge tail:', out.slice(-900)); process.exitCode = 1; }
finally { if (bridge?.exitCode === null) bridge.kill('SIGKILL'); setTimeout(() => process.exit(), 500); }
