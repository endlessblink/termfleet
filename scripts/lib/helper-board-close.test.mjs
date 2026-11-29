import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { boardClosePlan, releaseClosedHelper } from './helper-board-close.mjs';
import { recordStarter, settleStarter, readStarters, saveStarterClosure } from './helper-starter.mjs';
const directory = fileURLToPath(new URL('../../tools/master-plan-board', import.meta.url));
process.env.MASTER_PLAN_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'starter-board-home-'));
test.after(() => fs.rmSync(process.env.MASTER_PLAN_HOME, { recursive: true, force: true }));
const { openBoard } = await import(path.join(directory, 'board.mjs'));
const { startHelper } = await import(path.join(directory, 'helper-lifecycle.mjs'));
const starter = { kind: 'session', provider: 'claude', pid: 123, startTicks: '44', bootId: 'boot' };
function fixture(t, native = false, withRuntime = true) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'starter-board-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => { const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }); assert.equal(result.status, 0, result.stderr); };
  git('init', '-qb', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
  fs.writeFileSync(path.join(cwd, 'a'), 'a'); git('add', '.'); git('commit', '-qm', 'initial');
  const receipts = path.join(cwd, 'receipts'), pane = { id: 'terminal-child', cwd, provider: 'codex', sessionId: 'provider-session', runtimeRunId: 'run-1' };
  const request = { requestId: 'request-1', cwd, provider: 'codex', createdAt: 100 };
  const session = native ? 'tf-helper-terminal-child' : pane.sessionId;
  recordStarter(request, starter, { directory: receipts });
  settleStarter(request.requestId, { requestId: request.requestId, ok: true, childPaneId: pane.id }, { directory: receipts, runtimeRunId: withRuntime ? pane.runtimeRunId : null });
  if (native) fs.writeFileSync(path.join(cwd, 'request-1.intake.json'), JSON.stringify({ state: withRuntime ? 'started' : 'attached', requestId: request.requestId, request, childPaneId: pane.id, ...(withRuntime ? { runtimeRunId: pane.runtimeRunId } : {}), helperBoardSession: session, helperBoardClaimStatus: 'claimed' }), { mode: 0o600 });
  const helper = { ...readStarters({ directory: receipts })[0], starterRequestId: request.requestId };
  const board = openBoard({ cwd }); t.after(() => board.close());
  startHelper(board, { request: request.requestId, owner: 'helper', session });
  const closure = { version: 1, requestId: 'close-1', paneId: pane.id, daemonAbsent: true, closedAt: Date.now() };
  return { cwd, receipts, pane, helper, board, closure, save: () => saveStarterClosure(helper, pane, closure, { directory: receipts }) };
}

for (const native of [false, true]) for (const withRuntime of [false, true]) test(`verified close releases the exact ${native ? 'native board' : 'provider'} session through the real door (runtime evidence: ${withRuntime})`, async t => {
  const f = fixture(t, native, withRuntime), plan = await boardClosePlan(f.pane, f.helper, { directory });
  assert.equal(plan.needed, true);
  assert.equal(f.board.openClaims().length, 1);
  const saved = f.save(); releaseClosedHelper(plan, saved);
  assert.equal(f.board.openClaims().length, 0);
  assert.equal(f.board.record('helper-run', 'request-1').result.resultRef, `${saved.file}#outcome`);
  releaseClosedHelper(plan, saved);
  assert.equal((await boardClosePlan(f.pane, { ...f.helper, outcome: saved.outcome }, { directory })).needed, false);
});

test('verified pane closure without a native runtime releases only its matching claim', async t => {
  const f = fixture(t);
  const file = path.join(f.receipts, 'request-1.json');
  const row = JSON.parse(fs.readFileSync(file)); row.runtimeRunId = null; fs.writeFileSync(file, JSON.stringify(row));
  f.helper.runtimeRunId = null;
  const plan = await boardClosePlan(f.pane, f.helper, { directory });
  releaseClosedHelper(plan, f.save());
  assert.equal(f.board.openClaims().length, 0);
});

test('unverified termination and a replaced runtime cannot produce a release receipt', async t => {
  const f = fixture(t);
  assert.throws(() => saveStarterClosure(f.helper, f.pane, { ...f.closure, daemonAbsent: false }, { directory: f.receipts }), /could not be verified/);
  assert.throws(() => saveStarterClosure(f.helper, { ...f.pane, runtimeRunId: 'replacement' }, f.closure, { directory: f.receipts }), /binding changed/);
  assert.equal(f.board.openClaims().length, 1);
});

test('failed finish remains recoverable from saved outcome; replacement claims are protected', async t => {
  const f = fixture(t), plan = await boardClosePlan(f.pane, f.helper, { directory }), saved = f.save();
  assert.throws(() => releaseClosedHelper(plan, saved, { run: () => ({ status: 1, stderr: 'offline' }) }), /remains held/);
  assert.equal(f.board.openClaims().length, 1);
  const held = f.board.openClaims()[0]; f.board.release({ owner: held.owner, worktree: f.cwd, how: 'let-go' });
  const replacement = f.board.claim({ owner: held.owner, session: held.session, worktree: f.cwd, branch: 'main' });
  assert.throws(() => releaseClosedHelper(plan, saved), /remains held/);
  assert.equal(f.board.openClaims()[0].id, replacement.id);
});

test('wrong provider session and missing launch record refuse before closing', async t => {
  const f = fixture(t);
  await assert.rejects(boardClosePlan({ ...f.pane, sessionId: 'wrong' }, f.helper, { directory }), /no longer match/);
  await assert.rejects(boardClosePlan(f.pane, { starterRequestId: 'missing' }, { directory }), /no matching launch/);
  assert.equal(f.board.openClaims().length, 1);
});

test('inaccessible project is not mistaken for a non-git folder', async t => {
  const f = fixture(t);
  await assert.rejects(boardClosePlan({ ...f.pane, cwd: path.join(f.cwd, 'missing') }, f.helper, { directory }), /unavailable/);
});
