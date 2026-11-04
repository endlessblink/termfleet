import test from 'node:test';
import assert from 'node:assert/strict';
import * as gate from '../scripts/lib/reliability-gate.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { openCodeRepairDecision, captureOpenCodeOwnerRequest } from '../scripts/termfleet-opencode-status-plugin.js';

test('task progress is independent and all outstanding session repairs remain visible', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'repair-multiple-'));
  t.after(() => fs.rmSync(directory, {recursive:true,force:true}));
  const first = { version:1,kind:'repair',requestId:'R-1',sessionId:'session',repo:'/repo',producer:{task:'repair-task'} };
  const second = {...first,requestId:'R-2',producer:{task:'other-repair'}};
  fs.writeFileSync(gate.repairScopeFile('session',directory),JSON.stringify(second));
  fs.writeFileSync(path.join(directory,`request-${gate.digest('R-1')}.json`),JSON.stringify(first));
  const scope = gate.readRepairScope({sessionId:'session',repo:'/repo'},{directory});
  assert.equal(scope.contexts.length,2);
  const task = taskId => gate.providerRepairDecision({tool_name:'TaskUpdate',tool_input:{taskId,status:'completed'}},{scope});
  assert.equal(task('diagnosis-child').allow,true);
  assert.equal(task('repair-task').allow,false);
  assert.equal(task('other-repair').allow,false);
  const goal = gate.providerRepairDecision({tool_name:'update_goal',tool_input:{status:'complete'}},{scope});
  assert.ok(goal.gaps.some(gap => gap.startsWith('R-1:')));
  assert.ok(goal.gaps.some(gap => gap.startsWith('R-2:')));
});

test('OpenCode real chat callback uses canonical intake without rewriting owner input', () => {
  const output = {parts:[{type:'text',text:'Please repair the missing reply.'}]};
  let payload;
  assert.equal(captureOpenCodeOwnerRequest({sessionID:'opencode-session'},output,'/repo',(command,args,options) => {
    assert.equal(command,'termfleet-asks'); assert.deepEqual(args,['--hook']);
    payload=JSON.parse(options.input); return {status:0};
  }),true);
  assert.equal(payload.session_id,'opencode-session');
  assert.equal(payload.prompt,output.parts[0].text);
  assert.equal(payload.hook_event_name,'UserPromptSubmit');
  assert.equal(output.parts.length,1);
  assert.equal(captureOpenCodeOwnerRequest({sessionID:'x'},output,'/repo',()=>({error:new Error('missing CLI')})),false);
});

test('provider completion aliases share one scoped repair boundary', () => {
  const payloads = [
    { hook_event_name: 'PreToolUse', tool_name: 'update_goal', tool_input: { status: 'complete' } },
    { hook_event_name: 'PreToolUse', tool_name: 'functions.update_goal', tool_input: { status: 'complete' } },
    { type: 'tool.execute.before', input: { tool: 'TaskUpdate', sessionID: 'session' }, output: { args: { status: 'completed' } } },
    { tool_name: 'todowrite', tool_input: { todos: [{ status: 'completed' }] } },
    { tool_name: 'update_plan', tool_input: { plan: [{ status: 'completed' }] } },
    { tool_name: 'mcp__codex_apps__codex_goals_stop_goal', tool_input: { outcome: 'complete' } },
  ];
  for (const payload of payloads) {
    const result = gate.providerRepairDecision(payload, { scope: { error: 'repair evidence unavailable' } });
    assert.equal(result.allow, false);
    assert.equal(result.state, 'unverified');
  }
});

test('ordinary responses, investigation, progress, drafts, malformed events and stopping do not need repair proof', () => {
  for (const payload of [null, {}, { hook_event_name: 'Stop' }, { tool_name: 'read_file', tool_input: {} }, { tool_name: 'update_goal', tool_input: { status: 'blocked' } }, { type: 'tool.execute.after', input: { tool: 'TaskUpdate' }, output: { args: { status: 'completed' } } }]) {
    assert.equal(gate.providerRepairDecision(payload, { scope: { error: 'repair evidence unavailable' } }).allow, true);
  }
});

test('unregistered ordinary work does not inherit another repair scope', () => {
  assert.equal(gate.providerRepairDecision({ tool_name: 'update_goal', tool_input: { status: 'complete' } }, { scope: null }).allow, true);
});

test('OpenCode before and after adapters have parity with command hook decisions', () => {
  const checks = { scope: { error: 'repair needs proof' } };
  assert.equal(openCodeRepairDecision({ tool: 'TaskUpdate' }, { args: { status: 'completed' } }, 'before', '/repo', checks).allow, false);
  assert.equal(openCodeRepairDecision({ tool: 'TaskUpdate' }, { args: { status: 'completed' } }, 'after', '/repo', checks).allow, true);
  assert.equal(gate.providerRepairDecision({ tool_name: 'update_plan', tool_input: { plan: [{ status: 'completed' }, { status: 'in_progress' }] } }, checks).allow, true);
});

test('registered scope is bound to request, session and repository, never folder alone', () => {
  const context = { version: 1, kind: 'repair', requestId: 'request', sessionId: 'one', repo: '/repo' };
  const read = () => JSON.stringify(context);
  assert.equal(gate.readRepairScope({ sessionId: 'one', repo: '/repo' }, { read }).context.requestId, 'request');
  assert.ok(gate.readRepairScope({ sessionId: 'two', repo: '/repo' }, { read }).error);
  assert.ok(gate.readRepairScope({ sessionId: 'one', repo: '/other' }, { read }).error);
  assert.notEqual(gate.repairScopeFile('one'), gate.repairScopeFile('two'));
});

function evidenceFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reliability-chain-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (name, bytes) => { const file = path.join(root, name); fs.writeFileSync(file, bytes); return { path: file, sha256: gate.digest(bytes) }; };
  const c = { version: 1, kind: 'repair', requestId: 'request', sessionId: 'session', repo: root, revision: 'a'.repeat(40), baseRevision: 'b'.repeat(40), cause: { failedRule: 'The old authority treated missing observations as success.', replacementRule: 'Only independently read observations can complete this repair.' }, reproduction: write('reproduction.txt', 'reproduced'), artifact: write('artifact.bin', 'built fixture'), behavior: { contract: 'expected behavior', evidence: write('behavior.txt', 'observed fixture behavior') }, environment: { id: 'fixture-only', ...write('environment.txt', 'private fixture environment') } };
  const receipt = { version: 1, stage: 'delivered-e2e', producer: 'test-only-runner', requestId: c.requestId, sessionId: c.sessionId, revision: c.revision, artifactSha256: c.artifact.sha256, environmentId: c.environment.id, environmentSha256: c.environment.sha256 };
  c.delivered = write('e2e.json', JSON.stringify(receipt));
  return { context: c, receipt, write };
}

test('complete-looking JSON is unverified without a real independent producer adapter', t => {
  const { context } = evidenceFixture(t);
  const result = gate.repairCompletionDecision(context, { regression: () => true });
  assert.equal(result.allow, false);
  assert.deepEqual(result.gaps, ['independent delivered E2E producer verification']);
});

test('chain evaluator checks bytes and all bindings before invoking an application-owned producer', t => {
  const { context, receipt, write } = evidenceFixture(t);
  // Contract test only: this named producer exists solely in this isolated fixture.
  const checks = { regression: () => true, producers: { 'test-only-runner': ({ receipt: actual }) => actual.environmentId === 'fixture-only' } };
  assert.equal(gate.repairCompletionDecision(context, checks).allow, true);
  for (const key of ['requestId', 'sessionId', 'revision', 'artifactSha256', 'environmentId', 'environmentSha256']) {
    context.delivered = write('e2e.json', JSON.stringify({ ...receipt, [key]: 'wrong' }));
    assert.equal(gate.repairCompletionDecision(context, checks).allow, false, key);
  }
  context.delivered = write('e2e.json', JSON.stringify(receipt));
  fs.writeFileSync(context.artifact.path, 'changed after proof');
  assert.equal(gate.repairCompletionDecision(context, checks).allow, false);
});

test('completion batches share one producer deadline and expired budgets remain unverified', t => {
  const {context}=evidenceFixture(t);
  const deadlines=[];
  const checks={regression:()=>true,producers:{'test-only-runner':({deadline})=>{deadlines.push(deadline);return true;}}};
  const result=gate.providerRepairDecision({tool_name:'update_goal',tool_input:{status:'complete'}},{...checks,scope:{contexts:[context,context]}});
  assert.equal(result.allow,true);
  assert.equal(deadlines.length,2);
  assert.equal(deadlines[0],deadlines[1]);
  assert.equal(gate.repairCompletionDecision(context,{...checks,deadline:Date.now()-1}).allow,false);
  assert.equal(deadlines.length,2,'expired budgets cannot invoke an independent producer');
});

test('connector exposes auditable provider coverage and installs adapters only in an isolated home', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'reliability-install-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  for (const dir of ['.claude', '.codex', 'config/opencode']) fs.mkdirSync(path.join(home, dir), { recursive: true });
  const env = { ...process.env, HOME: home, XDG_DATA_HOME: path.join(home, 'data'), XDG_CONFIG_HOME: path.join(home, 'config'), OPENCODE_CONFIG_DIR: path.join(home, 'config/opencode') };
  const run = (...args) => JSON.parse(execFileSync(process.execPath, ['scripts/termfleet-connect-agents.mjs', '--json', ...args], { env, encoding: 'utf8' }));
  const before = run('--check');
  assert.equal(before.reliability.every(item => item.liveProviderExecution === 'unverified'), true);
  assert.equal(fs.existsSync(path.join(home, '.claude/settings.json')), false);
  const installed = run();
  for (const [provider, file] of [['claude', '.claude/settings.json'], ['codex', '.codex/hooks.json']]) {
    const hooks = JSON.parse(fs.readFileSync(path.join(home, file))).hooks;
    for (const name of ['PreToolUse', 'PostToolUse']) assert.equal(hooks[name].flatMap(group => group.hooks || [group]).filter(hook => hook.command.includes('termfleet-reliability-gate.mjs')).length, 1, provider + name);
  }
  assert.equal(installed.reliability.every(item => item.independentDeliveredProducer === 'unverified'), true);
  assert.equal(run('--check').ok, true);
  const copiedEvaluator = path.join(home, 'data/termfleet/agent-hooks/lib/reliability-gate.mjs');
  fs.writeFileSync(copiedEvaluator, '// providerRepairDecision: stale copied module\n');
  const stale = run('--check');
  assert.equal(stale.ok, false);
  assert.equal(stale.reliability.every(item => item.registration === 'not-connected'), true, 'matching filename or token cannot prove dependency closure');
  run();
  assert.equal(run('--check').ok, true);
  const malformed = spawnSync(process.execPath, ['scripts/termfleet-reliability-gate.mjs'], { input: 'broken json', env, encoding: 'utf8' });
  assert.equal(malformed.status, 0);
  assert.match(malformed.stderr, /no completion authority/);
  const scopedEnv = { ...env, TERMFLEET_RELIABILITY_DIR: path.join(home, 'repair-scopes') };
  const context = { version: 1, kind: 'repair', requestId: 'request', sessionId: 'session', repo: process.cwd(), lifecycle: {state:'owner-confirmed',ownerMsg:'agent string'} };
  const registered = spawnSync(process.execPath, ['scripts/termfleet-reliability-gate.mjs', '--register'], { input: JSON.stringify(context), env: scopedEnv, encoding: 'utf8' });
  assert.equal(registered.status, 0, registered.stderr);
  const complete = { hook_event_name: 'PreToolUse', session_id: 'session', cwd: process.cwd(), tool_name: 'update_goal', tool_input: { status: 'complete' } };
  const blocked = spawnSync(process.execPath, ['scripts/termfleet-reliability-gate.mjs'], { input: JSON.stringify(complete), env: scopedEnv, encoding: 'utf8' });
  assert.equal(blocked.status, 2);
  assert.equal(JSON.parse(blocked.stdout).hookSpecificOutput.permissionDecision, 'deny');
  const progress = spawnSync(process.execPath, ['scripts/termfleet-reliability-gate.mjs'], { input: JSON.stringify({ ...complete, tool_name: 'read_file', tool_input: {} }), env: scopedEnv, encoding: 'utf8' });
  assert.equal(progress.status, 0);
});
