import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as life from '../bridge/liveness.mjs';
import { terminalRowPreview } from '../app/mobile-session-controls.mjs';
import { shellRowState } from '../app/shell-row.mjs';
import { stateOf, delegate, waitForReply, resolvePane } from '../bridge/orchestrate.mjs';
import { closeOwnTerminal } from '../../scripts/lib/team-close.mjs';

// Pure/injected inventories and sends only: never contact the daemon.
const pane = { id: 'fixture-pane', provider: 'none', alive: true, turn: 'working', producing: true };
const session = (extra = {}) => ({ id: pane.id, pid: 123, runtimeRunId: 'fixture-run-a', lastExit: null, scrollbackBytes: 100, ...extra });
const inventory = (sessions) => ({ ok: true, value: { sessions } });

test('unavailable inventory overrides an old working turn and output', () => {
  assert.equal(stateOf({ ...pane, connection: 'unavailable', processState: 'unknown' }), 'unknown');
  assert.equal(stateOf({ ...pane, alive: null, processState: 'unknown' }), 'unknown');
});

test('explicit exit outranks stale working/output; tools and approvals retain protection', () => {
  assert.equal(stateOf({ ...pane, exited: true, processState: 'exited' }), 'closed');
  assert.equal(stateOf({ ...pane, producing: false, pendingTools: true, stalledForMs: 999999 }), 'working');
  assert.equal(stateOf({ ...pane, turn: 'waiting' }), 'waiting');
});

test('an unknown terminal cannot reach close admission', async () => {
  const unknown = { ...pane, provider: 'shell', alive: null, connection: 'unavailable', turn: 'idle', producing: false };
  let requests = 0;
  const result = await closeOwnTerminal({ query: pane.id, panes: [unknown], owned: [{ paneId: pane.id, at: 1 }],
    resolvePane, stateOf, branchGate: () => { throw Error('Unknown liveness reached close admission'); },
    request: async () => { requests++; return { ok: true }; } });
  assert.equal(result.ok, false);
  assert.match(result.text, /unknown|unavailable|verified/i);
  assert.equal(requests, 0);
});

test('an unavailable connection cannot send despite old alive fields', async () => {
  let sends = 0;
  const result = await delegate({ ...pane, connection: 'unavailable', processState: 'unknown' }, 'fixture message', {
    send: async () => { sends++; return { delivered: true }; },
  });
  assert.equal(result.notSent, true);
  assert.equal(sends, 0);
});

test('an exited process cannot send despite old alive fields', async () => {
  let sends = 0;
  const result = await delegate({ ...pane, exited: true, processState: 'exited' }, 'fixture message', {
    send: async () => { sends++; return { delivered: true }; },
  });
  assert.equal(result.notSent, true);
  assert.equal(sends, 0);
});

for (const terminalState of ['unknown', 'closed']) test(`waiting cannot accept stale calm after ${terminalState}`, async () => {
  let calls = 0;
  const result = await waitForReply(pane.id, { pollMs: 1, timeoutMs: 1000, panesFn: async () => [{ ...pane,
    producing: false, turn: calls++ === 0 ? 'working' : 'idle',
    ...(calls > 1 ? terminalState === 'unknown' ? { alive: null, connection: 'unavailable', processState: 'unknown' } : { alive: false } : {}),
  }] });
  assert.match(result.error || '', /closed|unavailable|unknown/i);
  assert.equal(result.reply, undefined);
  assert.equal(calls, 2, 'failure must not be counted as idle');
});

test('missing, malformed and ambiguous inventories do not prove absence', () => {
  for (const response of [null, { ok: true }, inventory(null), inventory({}), inventory([null]), inventory([session(), session()]), inventory([session({ id: '' })])]) {
    const observed = life.projectLivenessInventory(response, { samples: new Map(), now: 1 });
    assert.equal(observed.reachable, false);
    assert.equal(observed.byId.size, 0);
  }
  assert.equal(life.projectLivenessInventory(inventory([]), { samples: new Map(), now: 1 }).reachable, true);
});

test('authoritative exit and uncertain process fields stay distinct', () => {
  const exited = life.projectLivenessInventory(inventory([session({ lastExit: { code: 1, success: false, description: 'fixture exit' } })]), { samples: new Map(), now: 1 }).byId.get(pane.id);
  assert.equal(exited.alive, false);
  assert.equal(exited.processState, 'exited');
  assert.equal(exited.producing, false);
  for (const extra of [{ lastExit: undefined }, { pid: null }, { lastExit: 'broken' }, { lastExit: { success: false } }]) {
    const observed = life.projectLivenessInventory(inventory([session(extra)]), { samples: new Map(), now: 1 });
    assert.equal(stateOf(life.projectPaneLiveness(pane, observed)), 'unknown');
  }
});

test('same pane with a new run cannot inherit previous output activity', () => {
  const samples = new Map();
  for (const [now, bytes] of [[1, 100], [2, 200]]) life.projectLivenessInventory(inventory([session({ scrollbackBytes: bytes })]), { samples, now });
  const restarted = life.projectLivenessInventory(inventory([session({ runtimeRunId: 'fixture-run-b', scrollbackBytes: 999 })]), { samples, now: 3 }).byId.get(pane.id);
  assert.equal(restarted.firstLook, true);
  assert.equal(restarted.producing, false);
  assert.deepEqual(restarted.pulse, [0]);
  assert.equal(restarted.runtimeRunId, 'fixture-run-b');
});

test('shared projection separates absent, unavailable and intentionally sleeping', () => {
  assert.equal(stateOf(life.projectPaneLiveness(pane, { reachable: true, byId: new Map() })), 'closed');
  assert.equal(stateOf(life.projectPaneLiveness(pane, { reachable: false, byId: new Map() })), 'unknown');
  const sleeping = life.projectPaneLiveness(pane, { reachable: true, byId: new Map([[pane.id, { sleeping: true, sleptAt: 1 }]]) });
  assert.equal(sleeping.sleeping, true);
  assert.equal(sleeping.processState, 'sleeping');
  assert.equal(sleeping.producing, false);
  assert.equal(stateOf(sleeping), 'idle');
});

test('actual bridge inventory builder marks unavailable stale status unknown without starting a server', async () => {
  const source = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  const start = source.indexOf('async function buildCurrentPanes() {');
  const end = source.indexOf('\nconst sleepingDir =', start);
  assert(start >= 0 && end > start);
  const dependencies = {
    readWorkspace: () => ({}), canvasSidebarView: () => 'projects', inventoryVersion: () => 'fixture',
    listPanes: () => [pane], liveness: async () => ({ reachable: false, byId: new Map() }),
    applyVendorStatus: p => p, readSessionStatus: () => ({}), pendingAsk: () => null,
    projectPaneLiveness: life.projectPaneLiveness,
  };
  const build = new Function(...Object.keys(dependencies), `${source.slice(start, end)}; return buildCurrentPanes;`)(...Object.values(dependencies));
  const result = await build();
  assert.equal(result.daemon, false);
  assert.equal(result.panes.length, 1, 'a connection failure must not erase saved pane identity');
  assert.equal(stateOf(result.panes[0]), 'unknown');
  assert.equal(result.panes[0].producing, false);
});

test('unknown projection does not leave stale raw working fields for other consumers', () => {
  const projected = life.projectPaneLiveness({ ...pane, live: 'working', workingSince: 1 }, { reachable: false, byId: new Map() });
  assert.equal(projected.turn, 'unknown');
  assert.equal(projected.live, 'unknown');
  assert.equal(projected.workingSince, null);
  assert.deepEqual(projected.observedProviderState, { turn: 'working', live: 'working', workingSince: 1 });
});

test('actual UI renders uncertain working/idle/sleeping/approval facts as Connection unknown', () => {
  const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  const avatarLine = html.split('\n').find(line => line.startsWith('const avatarState='));
  const avatarState = new Function(`${avatarLine};return avatarState;`)();
  const statusStart = html.indexOf('const statusHtml = (pane) => {');
  const statusEnd = html.indexOf('\nconst updateClocks =', statusStart);
  const statusHtml = new Function('avatarState', 'ui', 'quotaHtml', 'duration', 'stallAge',
    `${html.slice(statusStart, statusEnd)};return statusHtml;`)(avatarState, text => text, () => '', () => '1m', () => '1m');
  const cardStart = html.indexOf('function card(p) {');
  const cardEnd = html.indexOf('\n// Closing a terminal:', cardStart);
  const dependencies = { avatarState, terminalRowPreview, ui: text => text, technicalTask: () => false, shortTask: text => text,
    projectLabel: text => text, localStorage: { getItem: () => null }, hasNewAnswer: () => false,
    shortWhen: () => '', esc: String, avatar: () => '', stateChip: (_kind, words) => words, rowProgressHtml: () => '',
    shellRowState, chromeLocale: 'en' };
  const card = new Function(...Object.keys(dependencies), `${html.slice(cardStart, cardEnd)};return card;`)(...Object.values(dependencies));
  for (const prior of [{ turn: 'working' }, { turn: 'idle' }, { sleeping: true }, { attention: { kind: 'approval' } }]) {
    const unknown = { ...pane, project: 'Fixture', connection: 'unavailable', processState: 'unknown', workingSince: 1, ...prior };
    assert.equal(avatarState(unknown), 'unknown');
    assert.match(card(unknown), /Connection unknown/);
    assert.doesNotMatch(card(unknown), /, Working|, Idle|>Working|>Idle/);
    assert.match(statusHtml(unknown), /Connection unknown/);
    assert.doesNotMatch(statusHtml(unknown), /Working|data-working-since/);
  }
  assert.equal(avatarState({ ...pane, sleeping: true }), 'sleeping');
  assert.equal(avatarState({ ...pane, attention: { kind: 'approval' } }), 'needs-you');
  assert.equal(avatarState(pane), 'producing');
  assert.equal(avatarState({ ...pane, producing: false }), 'working');
  assert.equal(avatarState({ ...pane, alive: false }), 'exited');
});
