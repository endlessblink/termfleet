import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bots, runBrain } from '../../bridge/bots.mjs';
import { CodexEngines } from '../../bridge/codex-engine.mjs';
import { moveToRecord } from '../../bridge/chat-record.mjs';
const [root, mode] = process.argv.slice(2), home = path.join(root, 'home'), dir = path.join(root, 'bots');
const scenario = JSON.parse(fs.readFileSync(path.join(root, 'options.json'), 'utf8'));
fs.mkdirSync(path.join(home, '.codex'), { recursive: true });
fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
const socket = path.join(root, 'daemon.sock'); fs.writeFileSync(socket, '');
const ledger = path.join(root, 'provider.json'), engines = new CodexEngines({ startMs: 500, resumeMs: 500, turnStartMs: 4000 });
const provider = fileURLToPath(new URL('./restart-correlated-provider.mjs', import.meta.url));
const bots = new Bots({ dir, fill: () => null, checks: { home, socket }, bins: { codex: provider },
  callerIssuer: () => { fs.appendFileSync(path.join(root, 'caller-issuance.log'), 'issued\n'); return null; },
  run: (bot, text, options) => {
    if (mode === 'start') assert.ok(options.engineExecution, 'the initial fault belongs to the ordinary correlated engine path');
    return runBrain(bot, text, { ...options, engines, bins: { codex: provider }, timeoutMs: 5000,
      env: { ...process.env, TC_CODEX_ENGINE: 'all', TERMFLEET_GENTLE_BRAINS: '0', FAKE_RESTART_LEDGER: ledger, FAKE_RESTART_LOST_ACK: scenario.lostAck ? '1' : '0', FAKE_RESTART_HELD: scenario.held ? '1' : '0', FAKE_RESTART_NEXT: scenario.next ? '1' : '0', FAKE_RESTART_COMPLETE: mode !== 'start' && scenario.prepareCrash ? '1' : '0', TC_CONFIG_DIR: root } });
  } });
bots.ownerWordsBase = path.join(root, 'owner-words');
const privateOwnerBase = path.resolve(bots.ownerWordsBase);
assert.ok(privateOwnerBase.startsWith(path.resolve(root) + path.sep), 'owner words must stay inside this private fixture');
assert.notEqual(privateOwnerBase, path.join(process.env.HOME || '', '.config', 'termcontrol'));
if (mode === 'start') {
  const { bot } = bots.create({ name: 'Recovery probe', cwd: root, provider: 'codex' });
  fs.writeFileSync(path.join(root, 'bot-id'), bot.id);
  if (scenario.record) await moveToRecord(bots.folder(bot.id), { approved: true });
  // Explicit ordinary input keeps this fixture on correlated engine recovery.
  // Authenticated owner intake during shutdown has its own protected admission tests.
  bots.closing = true;
  bots.send(bot.id, 'Calculate six times seven.', { owner: false, routine: { id: 'private-engine-recovery' } });
  if (scenario.batch) bots.send(bot.id, 'Also explain the calculation.', { owner: false, routine: { id: 'private-engine-recovery' } });
  assert.equal(bots.read(bot.id).ownerTaskReturn, undefined);
  assert.ok(bots.queues.entries(bot.id).every(row => row.cause.kind === 'routine' && row.of && !row.ownerAdmission));
  assert.ok(bots.messages(bot.id).filter(row => row.role === 'operator').every(row => row.origin === 'routine' && row.routine?.id === 'private-engine-recovery'));
  if (scenario.prepareCrash) {
    const change = bots.queues.change.bind(bots.queues), write = bots.write.bind(bots);
    bots.queues.change = (botId, row, state, patch) => {
      const saved = change(botId, row, state, patch);
      if (scenario.prepareCrash === 'leader' && patch?.execution?.state === 'preparing') process.exit(77);
      if (scenario.prepareCrash === 'follower' && patch?.executionId && !patch.execution) process.exit(78);
      return saved;
    };
    bots.write = (bot, options) => { const saved = write(bot, options); if (scenario.prepareCrash === 'inflight' && bot.inflight?.engineExecutionId) process.exit(79); return saved; };
  }
  bots.closing = false; bots.drain(bot.id);
  setTimeout(() => process.exit(80), 8000);
} else {
  const id = fs.readFileSync(path.join(root, 'bot-id'), 'utf8');
  const before = bots.read(id);
  if (mode === 'pause') bots.write({ ...before, paused: true });
  if (mode === 'stop' || mode === 'stop-next') bots.stop(id);
  if (mode === 'unpause') bots.write({ ...before, paused: false });
  if (mode === 'generation') bots.write({ ...before, generationId: 'changed-generation' }, { previousGeneration: before.generationId });
  if (mode === 'provider') bots.write({ ...before, active: 'claude' });
  if (mode === 'model') bots.write({ ...before, model: 'changed-model' });
  if (mode === 'source') { const source = bots.messages(id).find(row => row.role === 'operator'); bots.chat(id).erase(source.id, { id: source.id, role: 'deleted', text: '' }); }
  if (mode === 'cancel') { for (const entry of bots.queues.entries(id, ['running'])) bots.queues.change(id, entry, 'cancelled'); }
  if (mode === 'workflow') bots.write({ ...before, inflight: { ...before.inflight, workflowScope: { kind: 'owner-request-v1', claimId: 'different-claim' } } });
  if (['missing', 'ambiguous', 'in-progress', 'wrong-turn', 'progress-completes'].includes(mode)) {
    const state = JSON.parse(fs.readFileSync(ledger, 'utf8'));
    if (mode === 'missing') state.turn = null;
    if (mode === 'ambiguous') state.turn.items[0].clientId = 'different-client';
    if (mode === 'in-progress' || mode === 'progress-completes') state.turn.status = 'inProgress';
    if (mode === 'wrong-turn') state.turn.id = 'different-turn';
    fs.writeFileSync(ledger, JSON.stringify(state));
  }
  if (mode === 'append-crash') {
    const append = bots.append.bind(bots);
    bots.append = (botId, row) => { const saved = append(botId, row); if (row.role === 'bot' && !row.side) process.exit(73); return saved; };
  }
  if (mode === 'commitment-crash') {
    const append = bots.append.bind(bots);
    bots.append = (botId, row) => { const saved = append(botId, row); if (row.role === 'commitment') process.exit(74); return saved; };
  }
  if (mode === 'wake-crash') {
    const add = bots.queues.add.bind(bots.queues);
    bots.queues.add = (botId, text, metadata) => { const saved = add(botId, text, metadata); if (metadata?.publicationContinuation) process.exit(75); return saved; };
  }
  if (mode === 'settlement-crash') {
    const change = bots.queues.change.bind(bots.queues);
    bots.queues.change = (botId, row, state, patch) => { const saved = change(botId, row, state, patch); if (row.executionId && state === 'answered') process.exit(76); return saved; };
  }
  if (mode === 'held-crash') {
    const hold = bots.queues.holdForCorrection.bind(bots.queues);
    bots.queues.holdForCorrection = (...args) => { hold(...args); process.exit(80); };
  }
  bots.resumeInterrupted();
  if (mode === 'stop-next') {
    bots.closing = true; bots.send(id, 'Calculate eight times eight.', { owner: false, routine: { id: 'private-new-engine-job' } });
    bots.closing = false; bots.drain(id);
  }
  const until = Date.now() + 6000;
  while (bots.running.has(id) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10));
  if (mode === 'progress-completes') {
    const state = JSON.parse(fs.readFileSync(ledger, 'utf8')); state.turn.status = 'completed'; fs.writeFileSync(ledger, JSON.stringify(state));
    bots.now = () => Date.now() + 30_001;
    bots.kick(id); // same existing quiet sweep as bot-events; no new owner input
    while (bots.running.has(id) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10));
  }
  engines.stopAll();
  fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify({ bot: bots.read(id), rows: bots.messages(id), running: bots.running.has(id) }));
  process.exit(bots.running.has(id) ? 81 : 0);
}
