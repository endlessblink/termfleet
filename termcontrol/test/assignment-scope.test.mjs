import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createAssignmentScopeStore } from '../../scripts/lib/assignment-scope.mjs';
import { recordOwnerWords } from '../bridge/owner-words.mjs';
import { createHostScopeIntake } from '../bridge/assignment-scope-intake.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'assignment-scope-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const checkout = path.join(root, 'checkout'); fs.mkdirSync(checkout);
  let authority = { botId: 'aaaaaaaaaaaa', generationId: '11111111-1111-4111-8111-111111111111', ownerMessageId: 'owner-1',
    owner: { id: 'owner-1', botId: 'aaaaaaaaaaaa', text: 'Fix the local test and verify the result.' },
    items: [{ id: 'R-1', msgId: 'owner-1', source: 'bot:aaaaaaaaaaaa', status: 'new', assigned: [] }], target: null };
  let runtime = null;
  const directory = path.join(root, 'scope');
  const store = () => createAssignmentScopeStore({ directory, readAuthority: () => structuredClone(authority), readRuntime: () => structuredClone(runtime) });
  const input = { deliveryId: 'D-12345678', ownerRef: 'owner-1', requestIds: ['R-1'], checkout };
  return { root, directory, store, input, current: () => authority, change: update => { authority = update(authority); }, runtime: value => { runtime = value; } };
}

test('records original owner, canonical request and host-selected local scope durably before any effect', t => {
  const f = fixture(t), value = f.store().reserve(f.input);
  assert.equal(value.state, 'reserved');
  assert.equal(value.dispatchAllowed, false);
  assert.equal(value.authorization.reference, 'owner-1');
  assert.equal(value.authorization.interpretedScope, false);
  assert.deepEqual(value.proposedOperations, ['edit', 'build', 'test', 'verify']);
  assert.equal(value.policy.network, false);
  assert.deepEqual(value.policy.writableRoots, [f.input.checkout]);
  assert.equal(f.store().read(f.input.deliveryId).policySha256, value.policySha256);
  assert.equal(fs.statSync(f.directory).mode & 0o777, 0o700);
});

test('only a current typed host grant can reserve a one-shot native preparation attempt', t => {
  const f = fixture(t), current = f.current();
  const host = createHostScopeIntake({ directory: path.join(f.root, 'host-private'),
    readWorkspace: () => ({ groups: [{ id: 'project', projectRoot: f.input.checkout }] }), readBotWritableRoots: () => [] });
  const grant = host.issue({ bot: { id: current.botId, generationId: current.generationId },
    msg: { ...current.owner, role: 'operator' }, items: current.items,
    origin: 'controlled-e2e', intent: { preset: 'local-coding-v1', projectId: 'project' } });
  f.change(a => ({ ...a, scopeGrant: grant }));
  const store = f.store(), reservation = store.reserve({ ...f.input, prompt: 'Inspect the test.' });
  assert.equal(reservation.authorization.interpretedScope, true);
  const attempt = { creationRequestId: '22222222-2222-4222-8222-222222222222',
    targetPaneId: 'terminal-33333333-3333-4333-8333-333333333333-44444444-4444-4444-8444-444444444444' };
  const prepared = store.prepareNative(f.input.deliveryId, 0, attempt);
  assert.equal(prepared.executionAllowed, false);
  assert.equal(prepared.projectId, 'project');
  assert.equal(prepared.policy.prompt, 'Inspect the test.');
  assert.equal(store.read(f.input.deliveryId).state, 'native-preparing');
  assert.throws(() => f.store().prepareNative(f.input.deliveryId, 0, attempt), /revision|state/);
});

test('missing or changed typed authority cannot prepare a native launch', t => {
  const f = fixture(t), store = f.store(); store.reserve(f.input);
  assert.throws(() => store.prepareNative(f.input.deliveryId, 0), /typed host scope/);
  assert.equal(store.read(f.input.deliveryId).state, 'reserved');
});

test('missing owner, wrong request source, cross-message and legacy generation refuse before writing', t => {
  for (const mutate of [a => ({ ...a, owner: null }), a => ({ ...a, generationId: null }),
    a => ({ ...a, owner: { ...a.owner, id: 'other' } }), a => ({ ...a, items: [{ ...a.items[0], source: 'bot:another' }] }),
    a => ({ ...a, items: [{ ...a.items[0], msgId: 'unrelated' }] })]) {
    const f = fixture(t); f.change(mutate);
    assert.throws(() => f.store().reserve(f.input), /authority|owner|request|generation/);
    assert.equal(fs.existsSync(f.directory), false);
  }
});

test('duplicate reservation is never silently replaced, including after reconstruction', t => {
  const f = fixture(t); f.store().reserve(f.input);
  assert.throws(() => f.store().reserve(f.input), /already|reserved/);
  assert.equal(f.store().read(f.input.deliveryId).revision, 0);
});

test('reassignment, new owner, bot recreation and target identity changes invalidate instead of granting', t => {
  for (const mutate of [a => ({ ...a, ownerMessageId: 'owner-2' }), a => ({ ...a, generationId: '22222222-2222-4222-8222-222222222222' }),
    a => ({ ...a, items: [{ ...a.items[0], assigned: [{ pane: 'other', at: 2, delivery: 'D-other' }] }] }),
    a => ({ ...a, target: { paneId: 'other', incarnationId: 'run-2', provider: 'codex', sessionId: 'session-2' } })]) {
    const f = fixture(t); f.store().reserve(f.input); f.change(mutate);
    const result = f.store().claim(f.input.deliveryId, 0);
    assert.equal(result.allowed, false);
    assert.equal(f.store().read(f.input.deliveryId).state, 'invalidated');
  }
});

test('owner provenance and caller-provided native-looking data never supply missing scope/enforcement authority', t => {
  const f = fixture(t), store = f.store(); store.reserve({ ...f.input, automaticAllowed: true, enforced: true });
  f.runtime({ protocol: 'scoped-local-coding-v1', enforced: true });
  const result = store.claim(f.input.deliveryId, 0);
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'launcher-enforcement-unavailable');
  assert.equal(store.read(f.input.deliveryId).outbox, undefined);
});

test('explicit cancellation and stale revision prevent all later claims', t => {
  const f = fixture(t), store = f.store(); store.reserve(f.input);
  assert.throws(() => store.cancel(f.input.deliveryId, 9), /revision/);
  store.cancel(f.input.deliveryId, 0);
  assert.equal(f.store().claim(f.input.deliveryId, 1).allowed, false);
  assert.equal(f.store().read(f.input.deliveryId).state, 'cancelled');
});

test('interrupted state and unsettled lock remain conservative across restart', t => {
  const f = fixture(t), store = f.store(); store.reserve(f.input);
  fs.writeFileSync(path.join(f.directory, f.input.deliveryId + '.lock'), 'interrupted');
  assert.throws(() => f.store().claim(f.input.deliveryId, 0), /unsettled|busy/);
  assert.equal(store.read(f.input.deliveryId).outbox, undefined);
  assert.equal(fs.existsSync(path.join(f.directory, f.input.deliveryId + '.lock')), true);
});

test('invalid delivery IDs cannot create lock paths outside the store', t => {
  const f = fixture(t); f.store().reserve(f.input);
  assert.throws(() => f.store().claim('../outside', 0), /invalid delivery/);
  assert.equal(fs.existsSync(path.join(f.root, 'outside.lock')), false);
});

test('the actual team CLI writes a verified pre-dispatch reservation and refuses before any terminal effect', t => {
  const f = fixture(t), bot = path.join(f.root, 'bot'), req = path.join(f.root, 'requirements');
  fs.mkdirSync(bot); fs.mkdirSync(req);
  fs.writeFileSync(path.join(bot, 'bot.json'), JSON.stringify({ id: 'aaaaaaaaaaaa', generationId: f.current().generationId }));
  fs.writeFileSync(path.join(bot, 'chat.jsonl'), JSON.stringify({ id: 'owner-1', role: 'operator', text: 'Fix the local test and verify the result.' }) + '\n');
  recordOwnerWords({ id: 'owner-1', at: 1, botId: 'aaaaaaaaaaaa', bot: 'Fixture', text: 'Fix the local test and verify the result.' }, { base: f.root });
  fs.writeFileSync(path.join(req, 'ledger.jsonl'), JSON.stringify({ e: 'capture', id: 'R-1', n: 1, msgId: 'owner-1', source: 'bot:aaaaaaaaaaaa', words: 'Fix the local test', at: 1, topics: [] }) + '\n');
  const loader = path.join(f.root, 'loader.mjs');
  fs.writeFileSync(loader, `export async function load(url,context,next){let source;
    if(url.endsWith('/scripts/termfleet-child.mjs'))source='export * from '+JSON.stringify(url+'?actual')+';export const resolveCaller=()=>({kind:"bot",botId:"aaaaaaaaaaaa",name:"Fixture"});';
    if(url.endsWith('/scripts/lib/bot-caller.mjs'))source='export const ownerProviderSnapshotCurrent=()=>true;export const resolveBotCaller=()=>({botId:"aaaaaaaaaaaa",botFolder:process.env.SCOPE_BOT,generationId:"11111111-1111-4111-8111-111111111111"});';
    if(url.endsWith('/termcontrol/bridge/orchestrate.mjs'))source=\`export * from '\${url}?actual';export const fleetPanes=async()=>[{id:'worker',provider:'codex',sessionId:'session',cwd:process.env.SCOPE_CHECKOUT}];export const resolvePane=panes=>({pane:panes[0]});export const delegate=()=>{throw Error('TERMINAL EFFECT ATTEMPTED')};\`;
    if(url.endsWith('/termcontrol/bridge/liveness.mjs'))source=\`export * from '\${url}?actual';export const screenOf=()=>{throw Error('SCREEN EFFECT ATTEMPTED')};\`;
    return source?{format:'module',shortCircuit:true,source}:next(url,context);
  }`);
  const script = fileURLToPath(new URL('../../scripts/termfleet-team.mjs', import.meta.url));
  const result = spawnSync(process.execPath, ['--experimental-loader', loader, script, 'send', 'worker', '--owner-words', 'owner-1', '--req', 'R-1', '--continuation-scope', 'scoped-local-coding-v1', '--interrupt', 'Continue the original local task'],
    { encoding: 'utf8', env: { ...process.env, TC_CONFIG_DIR: f.root, TERMFLEET_REQ_DIR: req, XDG_DATA_HOME: path.join(f.root, 'data'),
      TERMFLEET_DAEMON_SOCKET: path.join(f.root, 'absent.sock'), SCOPE_BOT: bot, SCOPE_CHECKOUT: f.input.checkout } });
  assert.equal(result.status, 3, result.stderr);
  assert.match(result.stderr, /No scoped work was sent/);
  assert.doesNotMatch(result.stderr, /EFFECT ATTEMPTED/);
  const rows = fs.readdirSync(path.join(bot, 'assignment-scopes')).filter(name => name.endsWith('.json'));
  assert.equal(rows.length, 1);
  const saved = JSON.parse(fs.readFileSync(path.join(bot, 'assignment-scopes', rows[0]), 'utf8'));
  assert.equal(saved.authorization.reference, 'owner-1');
  assert.equal(saved.dispatchAllowed, false);
  assert.equal(saved.assignment.items[0].latestAssignment, null);
  assert.equal(fs.readFileSync(path.join(req, 'ledger.jsonl'), 'utf8').split('\n').filter(Boolean).length, 1);
});
