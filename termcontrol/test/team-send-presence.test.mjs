import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { refreshSendTarget } from '../../scripts/termfleet-team.mjs';
import { projectPaneLiveness } from '../bridge/liveness.mjs';

test('a reused provider identity and ambiguous pane address cannot receive input', async () => {
  const expected = { id: 'worker', provider: 'codex', sessionId: 'session', runtimeRunId: 'run', alive: true,
    connection: 'available', processState: 'running', providerPresence: { state: 'running', pid: 50, startTime: '100' } };
  for (const current of [
    [{ ...expected, providerPresence: { ...expected.providerPresence, pid: 51 } }],
    [{ ...expected, providerPresence: { ...expected.providerPresence, startTime: '101' } }],
    [expected, { ...expected }], [],
  ]) await assert.rejects(refreshSendTarget(expected, async () => current), /original agent connection/);
});

test('stale and future process observations are rejected after the real liveness projection', async () => {
  const life = { pid: 40, runtimeRunId: 'run', alive: true, processState: 'running' };
  const expected = { id: 'worker', provider: 'codex', sessionId: 'session', runtimeRunId: 'run', alive: true,
    providerPresence: { state: 'running', rootPid: 40, runtimeRunId: 'run', provider: 'codex', sessionId: 'session', observedAt: 10000 } };
  for (const observedAt of [6999, 10001]) {
    const current = projectPaneLiveness({ ...expected, providerPresence: { ...expected.providerPresence, observedAt } },
      { reachable: true, byId: new Map([['worker', life]]), now: 10000 });
    await assert.rejects(refreshSendTarget(expected, async () => [current]), /original agent connection/);
  }
});

function run(t, mode, interrupt = false, command = 'send', extra = []) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-send-presence-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const trace = path.join(root, 'effects.jsonl'), loader = path.join(root, 'loader.mjs');
  if (mode === 'save-failure') fs.writeFileSync(path.join(root, 'helpers.json'), '{broken');
  fs.writeFileSync(loader, `export async function load(url,ctx,next){let code;
    const original='export * from '+JSON.stringify(url+'?fixture')+';';
    if(url.endsWith('/scripts/termfleet-child.mjs'))code=original+'export const resolveCaller=()=>({kind:"terminal",paneId:"sender"});';
    if(url.endsWith('/scripts/lib/bot-caller.mjs'))code=original+'export const resolveBotCaller=()=>process.env.FIXTURE_MODE==="host"?{botFolder:process.env.FIXTURE_ROOT,workflowScope:{kind:"owner-request-v1",claimId:"claim",requestIds:[]}}:["timeout","save-failure"].includes(process.env.FIXTURE_MODE)?{botFolder:process.env.FIXTURE_ROOT}:null;';
    if(url.endsWith('/scripts/lib/owner-report-client.mjs'))code=\`import fs from 'node:fs';export const dispatchOwnerReport=async body=>{fs.appendFileSync(process.env.FIXTURE_TRACE,JSON.stringify({effect:'host',body})+'\\\\n');return {ok:true,state:'submitted-unverified',received:false,assignmentId:body.assignmentId,reportIntentId:'intent',message:'Receipt and checked answer remain owed.'};};\`;
    if(url.endsWith('/termcontrol/bridge/orchestrate.mjs'))code=original+\`import fs from 'node:fs';let count=0;
      export const fleetPanes=async()=>{count++;const mode=process.env.FIXTURE_MODE,at={'after-escape':3,'before-enter':4,'before-delegate':5}[mode];const broken=mode==='absent'||(count>1&&mode==='exited')||(at&&count>=at);return [{id:'worker',provider:'codex',sessionId:count>1&&mode==='replaced'?'other':'session',runtimeRunId:count>1&&mode==='new-run'?'new-run':'run',cwd:'/',alive:true,processState:'running',connection:'available',turn:broken?'unknown':'idle',providerPresence:{state:broken?'absent':'running',provider:'codex',sessionId:'session',runtimeRunId:'run',rootPid:20,rootStartTime:'100',pid:21,startTime:'101'}}];};
      export const delegate=async()=>{fs.appendFileSync(process.env.FIXTURE_TRACE,JSON.stringify({effect:'delegate'})+'\\\\n');return {held:true};};\`;
    if(url.endsWith('/termcontrol/bridge/orchestrate.mjs'))code+='export const waitForReply=async()=>({error:"Timed out"});';
    if(url.endsWith('/scripts/termfleetctl.mjs'))code=original+\`import fs from 'node:fs';export const requestDaemon=async req=>{fs.appendFileSync(process.env.FIXTURE_TRACE,JSON.stringify({effect:'input',data:req.data})+'\\\\n');return {ok:true,value:process.env.FIXTURE_MODE==='inner-rejection'?{ok:false,error:'Exact provider admission refused'}:{ok:true}};};\`;
    if(url.endsWith('/termcontrol/bridge/liveness.mjs'))code=original+'export const screenOf=async()=>"fixture startup";';
    if(url.endsWith('/termcontrol/bridge/delivery.mjs'))code=original+'export const trustDecision=()=>({press:"1",note:"fixture trust"});';
    return code?{format:'module',shortCircuit:true,source:code}:next(url,ctx);
  }`);
  const result = spawnSync(process.execPath, ['--experimental-loader', loader,
    new URL('../../scripts/termfleet-team.mjs', import.meta.url).pathname,
    command, 'worker', 'Private fixture question', '--no-req', 'Private fixture', ...(interrupt ? ['--interrupt'] : []),...extra],
  { encoding: 'utf8', env: { ...process.env, XDG_DATA_HOME: path.join(root, 'data'), TC_CONFIG_DIR: path.join(root, 'config'),
    TERMFLEET_REQ_DIR: path.join(root, 'req'), FIXTURE_ROOT: root, FIXTURE_TRACE: trace, FIXTURE_MODE: mode }, timeout: 15000 });
  const effects = fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
  return { ...result, effects };
}

for (const mode of ['absent', 'exited', 'replaced', 'new-run']) test(`send refuses ${mode} provider before any terminal effect`, t => {
  const result = run(t, mode, true);
  assert.deepEqual(result.effects, [], 'neither Escape, startup answer nor delegation may reach a dead or replaced provider');
  assert.notEqual(result.status, 0, result.stderr);
  assert.match(result.stderr, /original agent connection/);
});

for (const [mode, data] of [['after-escape', ['\u001b']], ['before-enter', ['\u001b', '1']], ['before-delegate', ['\u001b', '1', '\r']]]) test(`send rechecks ${mode} and stops remaining effects`, t => {
  const result = run(t, mode, true);
  assert.notEqual(result.status, 0, result.stderr);
  assert.deepEqual(result.effects, data.map(data => ({ effect: 'input', data })));
  assert.match(result.stderr, /original agent connection/);
});

test('the same living provider still receives input and reports its queue honestly', t => {
  const result = run(t, 'live');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.effects, [{ effect: 'input', data: '1' }, { effect: 'input', data: '\r' }, { effect: 'delegate' }]);
  assert.match(result.stdout, /saved in its queue/);
  assert.match(result.stdout, /not confirmed/);
});

test('a daemon rejection inside a successful transport stops all remaining input', t => {
  const result = run(t, 'inner-rejection', true);
  assert.notEqual(result.status, 0, result.stdout);
  assert.deepEqual(result.effects, [{ effect: 'input', data: '\u001b' }]);
  assert.match(result.stderr, /admission refused/);
});

test('an ask timeout records observation without promising an unproven wake', t => {
  const result = run(t, 'timeout', false, 'ask');
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /will be woken|will wake|when it finishes/i);
  assert.match(result.stdout, /not confirmed/i);
});

test('queued input with failed observation storage is reported as uncertain without resending', t => {
  const result = run(t, 'save-failure');
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, /observation receipt could not be saved/);
  assert.equal(result.effects.filter(e => e.effect === 'delegate').length, 1);
});

test('owner assignment uses the host reservation before any local terminal effect', t => {
  const result=run(t,'host');
  assert.equal(result.effects.length,1,'only the host may perform prospective assignment effects');
  assert.equal(result.effects[0].effect,'host');
  assert.equal(result.effects[0].body.assignmentId,'claim');
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/submitted-unverified|remain owed/i);
  assert.doesNotMatch(result.stdout,/it received it|will be woken/i);
});

test('owner workflow cannot bypass durable reporting with observation mode', t=>{
 const result=run(t,'host',false,'send',['--observe']);
 assert.deepEqual(result.effects,[],'coordination wording must not authorize legacy terminal effects');
 assert.notEqual(result.status,0);assert.match(result.stderr,/owner.*observ|observ.*owner/i);
});
