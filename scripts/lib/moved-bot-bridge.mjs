// A private bridge with stand-in providers for one bot, used by the coach proof and the moved-bot guard. Never live data.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { privateBridgeEnvironment } from './private-bridge-environment.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(what, fn, ms = 60000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(60); } throw Error(`TIMED OUT: ${what}`); }

export async function movedBotBridge({ root, id, automatic = false, fastTimers = false, claude = false }) {
  const config = path.join(root, 'config'), req = path.join(root, 'req'), bin = path.join(root, 'bin'), home = path.join(root, 'home'), folder = path.join(config, 'bots', id);
  for (const d of [config, req, bin, home, path.join(home, '.codex'), path.join(home, '.claude')]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(home, '.codex/auth.json'), '{}'); fs.writeFileSync(path.join(home, '.claude/.credentials.json'), '{}'); // only their presence is checked
  fs.writeFileSync(path.join(root, 'absent-host-daemon.sock'), ''); // "the terminal service is there"; nothing answers on it
  const launches = path.join(root, 'launches');
  // A stand-in Codex: it answers by what it was asked, and records how it was started.
  fs.writeFileSync(path.join(bin, 'codex'), `#!${process.execPath}
const fs=require('node:fs'),{execFileSync}=require('node:child_process');(async()=>{let stdin='';if(process.argv.at(-1)==='-')for await(const p of process.stdin)stdin+=p;
const args=process.argv.slice(2),all=stdin||args.at(-1),said=(all.split('Noam says:').at(-1).match(/HANG here|ASKME now|REMEMBER please|STARTHELPER now|SENDHELPER terminal-[0-9a-f-]+|MARK-[a-z0-9]+/)||[''])[0]; // the message comes before everything the prompt adds to it
fs.appendFileSync(${JSON.stringify(launches)},JSON.stringify({args:args.map(a=>a.slice(0,120)),said,prompt:all,images:args.filter(a=>a.startsWith('--image='))})+'\\n');
const say=o=>console.log(JSON.stringify(o));say({type:'thread.started',thread_id:args[1]==='resume'?args[2]:require('node:crypto').randomUUID()}); // a resumed conversation keeps its id, as in the real one
const step=(c,r)=>{say({type:'item.started',item:{id:c,type:'command_execution',command:c}});say({type:'item.completed',item:{id:c,type:'command_execution',exit_code:r,status:r?'failed':'completed'}});};
const answer=t=>{say({type:'item.completed',item:{type:'agent_message',text:t}});say({type:'turn.completed'});};
if(/HANG/.test(said)){step('ls',0);return setInterval(()=>{},1000);}
if(/ASKME/.test(said)){step('ls',0);return answer('About: the plan\\n\\n[question]\\nWhich plan should I use?\\n- Plan one\\n- Plan two\\n[/question]');}
if(/STARTHELPER/.test(said)){await new Promise(r=>setTimeout(r,400));const r=require('node:child_process').spawnSync(process.execPath,[${JSON.stringify(path.join(repo, 'scripts/termfleet-team.mjs'))},'start','--provider','codex','--project-id','private-project','--json'],{encoding:'utf8'});
  fs.writeFileSync(${JSON.stringify(path.join(root, 'start.json'))},JSON.stringify({status:r.status,out:r.stdout,err:r.stderr.slice(-600),at:Date.now()}));
  if(!r.status)for(let n=0;n<150&&!fs.existsSync(${JSON.stringify(path.join(root, 'started'))});n++)await new Promise(r=>setTimeout(r,100)); // the turn goes on while the app takes the start
  step('termfleet-team start --provider codex',r.status||0);return answer('About: the helper. '+(r.status?'It was not started.':'It is reserved; its receipt is not verified.'));}
if(/SENDHELPER/.test(said)){const pane=said.split(' ')[1];const r=require('node:child_process').spawnSync(process.execPath,[${JSON.stringify(path.join(repo, 'scripts/termfleet-team.mjs'))},'send',pane,'Please continue the private check.','--no-req','private send check'],{encoding:'utf8',env:process.env,timeout:60000});
  fs.appendFileSync(${JSON.stringify(path.join(root, 'sends.jsonl'))},JSON.stringify({pane,status:r.status,out:(r.stdout||'').slice(-400),err:(r.stderr||'').slice(-600),at:Date.now()})+'\\n');
  step('termfleet-team send',r.status||0);return answer('About: the helper. '+(r.status?'It was not sent.':'It was sent.'));}
if(/REMEMBER/.test(said)){let out='';try{out=execFileSync(process.execPath,[${JSON.stringify(path.join(repo, 'scripts/termfleet-memory.mjs'))},'search','pineapple'],{encoding:'utf8'});}catch(e){out='FAILED '+String(e.stdout||e.message).slice(0,200);}step('termfleet-memory search pineapple',0);return answer('About: memory. Found: '+out.replace(/\\s+/g,' ').slice(0,300));}
step('grep -c animation',0);answer('About: your message. Stand-in answer '+(said.match(/MARK-[a-z0-9]+/)||['none'])[0]+'.');})();`, { mode: 0o700 });
  // A stand-in Claude for a Claude bot; every other bot's check proves it was never started.
  fs.writeFileSync(path.join(bin, 'claude'), !claude ? `#!/bin/sh\nexit 9\n` : `#!${process.execPath}
const fs=require('node:fs'),args=process.argv.slice(2),all=args[1]||'',said=(all.split('Noam says:').at(-1).match(/HANG here|SENDHELPER terminal-[0-9a-f-]+|MARK-[a-z0-9]+/)||[''])[0];
fs.appendFileSync(${JSON.stringify(launches)},JSON.stringify({args:args.map(a=>a.slice(0,120)),said,prompt:all,images:[]})+'\\n');
if(/SENDHELPER/.test(said)){const pane=said.split(' ')[1];const r=require('node:child_process').spawnSync(process.execPath,[${JSON.stringify(path.join(repo, 'scripts/termfleet-team.mjs'))},'send',pane,'Please continue the private check.','--no-req','private send check'],{encoding:'utf8',env:process.env,timeout:60000});
  fs.appendFileSync(${JSON.stringify(path.join(root, 'sends.jsonl'))},JSON.stringify({pane,status:r.status,out:(r.stdout||'').slice(-400),err:(r.stderr||'').slice(-600),at:Date.now()})+'\\n');
  const t='About: the helper. '+(r.status?'It was not sent.':'It was sent.'),o=x=>console.log(JSON.stringify(x));o({type:'system',subtype:'init',session_id:'standin-'+process.pid,model:'stand-in'});o({type:'assistant',message:{content:[{type:'text',text:t}]}});o({type:'result',subtype:'success',result:t,session_id:'standin-'+process.pid});process.exit(0);}
const say=o=>console.log(JSON.stringify(o)),text='About: your message. Stand-in answer '+(said||'none')+'.';say({type:'system',subtype:'init',session_id:'standin-'+process.pid,model:'stand-in'});
say({type:'assistant',message:{content:[{type:'tool_use',id:'t1',name:'Bash',input:{command:'ls'}}]}});
if(said==='HANG here')setInterval(()=>{},1000);else{say({type:'assistant',message:{content:[{type:'text',text}]}});say({type:'result',subtype:'success',result:text,session_id:'standin-'+process.pid});}`, { mode: 0o700 });
  const listener = net.createServer(); await new Promise((r) => listener.listen(0, '127.0.0.1', r)); const port = listener.address().port; await new Promise((r) => listener.close(r));
  const base = `http://127.0.0.1:${port}`;
  const env = { ...privateBridgeEnvironment(root, { port, config, req, bin, home }), TC_CODEX_BIN: path.join(bin, 'codex'), TC_CLAUDE_BIN: path.join(bin, 'claude'), TERMFLEET_GENTLE_BRAINS: '0', TC_PAUSE_AUTOMATIC_ACTIONS: automatic ? '0' : '1',
    // Every timer runs, shortened: none of the private bridge's "off" switches.
    ...(fastTimers ? { NODE_OPTIONS: `--import ${path.join(repo, 'scripts/lib/fast-timers.mjs')}`, TC_FAST_TIMERS_LOG: path.join(root, 'timers.json'),
      ...Object.fromEntries(['CANARY', 'TERMINAL_HEALTH', 'WAITING_NOTIFY', 'AUTO_CLEANUP', 'AUTO_SLEEP', 'AGENT_HEALTH', 'WATCHDOG'].map((k) => [`TC_NO_${k}`, ''])) } : {}) };
  process.env.TC_CONFIG_DIR = config;
  const { createAccount, verify, mintSession } = await import('../../termcontrol/bridge/accounts.mjs');
  createAccount('owner@example.test', 'fixture-only-password');
  const cookie = `tc_session=${mintSession(verify('owner@example.test', 'fixture-only-password')).value}`;
  const state = { out: '', child: null };
  const api = {
    base, cookie, config, req, folder, env, home, state,
    async start() {
      const child = state.child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.on('data', (d) => { state.out += d; }); child.stderr.on('data', (d) => { state.out += d; });
      await until('bridge up', async () => { if (child.exitCode !== null) throw Error(`bridge exited: ${state.out.slice(-900)}`); try { await fetch(`${base}/login`); return true; } catch { return false; } });
    },
    async stop(signal = 'SIGTERM') { const child = state.child; if (!child || child.exitCode !== null || child.signalCode !== null) return; const gone = new Promise((r) => child.once('close', r)); child.kill(signal); await Promise.race([gone, sleep(20000).then(() => { throw Error('bridge did not stop'); })]); },
    async http(method, url, body) { const r = await fetch(base + url, { method, redirect: 'manual', headers: { cookie, origin: base, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); const text = await r.text(); let parsed = null; try { parsed = JSON.parse(text); } catch { /* not json */ } return { status: r.status, text, body: parsed }; },
    view: async () => (await api.http('GET', `/api/bot?id=${id}`)).body,
    send: (text, extra = {}) => api.http('POST', '/api/bot/send', { id, text, ...extra }),
    launches: () => { try { return fs.readFileSync(launches, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } },
  };
  return api;
}
