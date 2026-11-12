import { fixtureCompletionObservation } from './fixtures/completion-admission.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bots, runBrain } from '../bridge/bots.mjs';
import { observeCodexCompletion } from '../bridge/helper-completions.mjs';
import { record, captureMessage, loadLedger } from '../bridge/requirements.mjs';

function fixture(t, { dependentQuestion = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-parent-process-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const invocations = path.join(dir, 'invocations.jsonl'), config = path.join(dir, 'fixture.json');
  const bins = {};
  for (const provider of ['codex', 'claude']) {
    bins[provider] = path.join(dir, `fake-${provider}.mjs`);
    fs.copyFileSync(fileURLToPath(new URL('./fixtures/helper-parent-cli.mjs', import.meta.url)), bins[provider]);
    fs.chmodSync(bins[provider], 0o755);
  }
  function open() {
    const bots = new Bots({ completionObservation: fixtureCompletionObservation, dir: path.join(dir, 'bots'), bins, fill: () => null, providerGate: () => {},
      run: (bot, text, options) => runBrain(bot, text, { ...options, onUsage: () => {}, env: { TF_PARENT_FIXTURE: config, TERMFLEET_GENTLE_BRAINS: '0' } }) });
    // Isolate unrelated live inventory/config discovery; keep actual turn, drain,
    // producer, durable outbox, canonical ledger and CLI child process intact.
    bots.preflight = () => ({ ok: true });
    bots.terminalDigest = () => ''; bots.liveNow = () => null;
    bots.returnIfReset = () => {}; bots.freshStartIfFull = () => {};
    bots.drain = () => {}; // hold delivery until explicit test-controlled drain
    return bots;
  }
  const bots = open(), { bot } = bots.create({ name: 'Offline parent', provider: 'claude', cwd: dir });
  const saved = bots.read(bot.id); saved.active = 'codex'; saved.sessions.codex = 'parent-existing-session'; bots.write(saved);
  bots.append(bot.id, { id: 'owner-original', role: 'operator', text: 'Verify the worker artifact against its expected bytes.' });
  captureMessage({ project: 'isolated', source: `bot:${bot.id}`, msgId: 'owner-original', at: 1, text: 'Verify the worker artifact against its expected bytes.' }, { dir: bots.reqDir() });
  record([{ e: 'assign', id: 'R-1', at: 2, pane: 'worker-pane', delivery: 'D-original' }], { dir: bots.reqDir() });
  const artifact = path.join(dir, 'artifact.txt'); fs.writeFileSync(artifact, 'expected checked bytes\n');
  fs.writeFileSync(config, JSON.stringify({ artifact, invocations, dependentQuestion, ledger: bots.reqDir(), source: `bot:${bot.id}`, requirementsModule: new URL('../bridge/requirements.mjs', import.meta.url).href }));
  const helper = { paneId: 'worker-pane', at: 3, task: 'Produce the fixture artifact', completionEnrollment: { source: 'fixture-source', cursor: 0 } };
  const pane = { id: 'worker-pane', provider: 'codex', sessionId: 'worker-session' };
  const produce = instance => observeCodexCompletion({ bots: instance, bot: instance.read(bot.id), helper, pane,
    lifecycle: () => ({ source: 'fixture-source', cursor: 10, endBoundary: 10, activeTurn: null, completions: [{ turnId: 'worker-turn', cursor: 10, source: 'fixture-result:worker-turn', result: 'Artifact produced; parent must verify.' }] }),
    safeToClose: false, closeCheck: () => [], now: Date.now(), snapshot: () => '' });
  const calls = () => fs.existsSync(invocations) ? fs.readFileSync(invocations, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
  const drain = async instance => { instance.reconcileHelperEvents(bot.id); await Bots.prototype.drain.call(instance, bot.id); };
  return { dir, bots, bot, artifact, open, produce, calls, drain, item: () => loadLedger({ dir: bots.reqDir() }).items.get('R-1') };
}


import {createAutomaticActionBarrier} from '../bridge/automation-pause.mjs';
import {createTerminalHealth, recoverTerminal} from '../bridge/terminal-health.mjs';
import {createHelperCompletionPublisher} from '../bridge/helper-completion-publication.mjs';

// Reconstruction models interruption at a persisted boundary. The fake provider
// is a real child process; this is not installed-app or real-provider proof.
test('preflight recovery refusal permits one checked original-chat return across reconstruction', async t => {
  const f=fixture(t), sessions=path.join(f.dir,'sessions');fs.mkdirSync(sessions);
  const broken={id:'terminal-refused',provider:'codex',sessionId:'saved-session',cwd:f.dir,task:'Unfinished work',turn:'working',updatedAt:1};
  const stem=path.join(sessions,Buffer.from(broken.id).toString('hex'));
  fs.writeFileSync(stem+'.meta.json',JSON.stringify({recoveryKind:'shell',provider:null,launchProfile:'managed-agent-no-auto-resume-v1'}));
  fs.writeFileSync(stem+'.lifecycle.json',JSON.stringify('recoverable'));
  fs.writeFileSync(stem+'.scrollback','');
  let now=1_000_000, attempts=0, asks=0;
  function open(bots) {
    const automatic=createAutomaticActionBarrier({operationsDir:path.join(f.dir,'operations'),env:{}});
    const health=createTerminalHealth({file:path.join(f.dir,'health.json'),now:()=>now,activity:()=>1,commits:()=>[],
      snapshot:async()=>({reachable:true,panes:[broken],byId:new Map(),agents:new Map()}),
      recover:automatic.guard(p=>{attempts++;return recoverTerminal(p,{dir:sessions,ask:async()=>{asks++;assert.fail('preflight must not call daemon');}});}),
      retire:()=>assert.fail('must not retire unfinished work')});
    return {bots,automatic,health,publish:createHelperCompletionPublisher({automatic,bots}),
      drain:()=>automatic.run(()=>f.drain(bots),{label:'fixture parent return',reference:{botId:f.bot.id}})};
  }
  const first=open(f.bots);
  await first.health.sweep({repair:true});now+=300_001;
  assert.equal((await first.health.sweep({repair:true})).terminals[0].status,'blocked');
  assert.equal(asks,0);assert.equal(attempts,1);
  assert.equal(first.automatic.paused,false,'known pre-effect refusal must leave returned results admitted');
  f.produce(first.bots);
  const [eventId,event]=Object.entries(first.bots.read(f.bot.id).helperEvents)[0];
  assert.equal(event.state,'pending');assert.ok(event.sourceReceipt);
  assert.equal(f.calls().length,0,'interrupt after durable completion and before parent execution');
  const reopened=open(f.open());await reopened.health.sweep({repair:true});
  assert.equal(attempts,1);assert.equal(asks,0);
  assert.deepEqual(reopened.bots.read(f.bot.id).helperEvents[eventId].sourceReceipt,event.sourceReceipt);
  f.produce(reopened.bots);await reopened.publish();await reopened.drain();
  assert.equal(f.calls().length,1);assert.equal(f.calls()[0].sawRequest,true);assert.equal(f.calls()[0].sawExactResult,true);
  assert.ok(f.calls()[0].args.includes('parent-existing-session'));
  const replies=reopened.bots.messages(f.bot.id).filter(row=>row.role==='bot');
  assert.equal(replies.length,1);assert.match(replies[0].text,/independently read.*exact bytes matched/);
  assert.equal(f.item().status,'answered');assert.equal(f.item().assigned.at(-1).delivery,'D-original');
  assert.equal(reopened.bots.read(f.bot.id).helperEvents[eventId].state,'delivered');
  const again=open(f.open());await again.health.sweep({repair:true});
  for(let n=0;n<2;n++){f.produce(again.bots);await again.publish();await again.drain();}
  assert.equal(f.calls().length,1,'reconstruction and duplicate observations cannot repeat parent input');
  assert.equal(again.bots.messages(f.bot.id).filter(row=>row.role==='bot').length,1);
  assert.equal(again.bots.messages(f.bot.id).filter(row=>row.system==='finished'&&row.helperCompletionId===eventId).length,1);
  assert.equal(attempts,1);assert.equal(asks,0);
});
