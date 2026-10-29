// Noam 2026-10-20: close a terminal from the phone and from a bot, through the card's own close.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { planCloseRequest, CLOSE_REQUEST_MAX_AGE_MS } from '../src/lib/closeRequests.ts';

const tabs = [
  { id: 'tab-a', title: 'Fix the photo upload', terminals: [{ id: 'p1' }] },
  { id: 'tab-b', title: 'Two panes', terminals: [{ id: 'p2' }, { id: 'p3' }] },
];
const req = (over = {}) => JSON.stringify({ version: 1, kind: 'close', requestId: 'req-12345678', paneId: 'terminal-tab-a-p1', by: 'phone', createdAt: 1000, ...over });

test('automatic requests cannot enter manual card close before admission authority exists', () => {
  for (const over of [
    { by: 'auto-cleanup' },
    { kind: 'close-finished-helper' },
    { finishedHelperProof: { version: 1, completionToken: 'stale' } },
    { kind: 'close-finished-helper', finishedHelperProof: { version: 1, paneId: 'terminal-tab-a-p1', completionToken: 'current-looking-token' } },
  ]) {
    const plan = planCloseRequest(req(over), tabs, 2000);
    assert.equal(plan.ok, false);
    assert.equal(plan.reason, 'guard-unavailable');
  }
});

test('actual application loop refuses automatic proof without changing the card; manual close remains usable', async () => {
  const ts = await import('typescript');
  const vm = await import('node:vm');
  const text = fs.readFileSync(new URL('../src/lib/closeRequestLoop.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(text + '\nexport { tick };', { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  for (const automatic of [true, false]) {
    let closes = 0, result;
    const exports = {};
    const invoke = async (name, args) => {
      if (name === 'fs_home_dir') return '/fixture';
      if (name === 'fs_list_dir') return [{ name: 'req.request.json', path: '/fixture/req.request.json', isDir: false }];
      if (name === 'fs_read_file') return req({ createdAt: Date.now(), ...(automatic ? { kind: 'close-finished-helper', finishedHelperProof: { version: 1, completionToken: 'current-looking-token' } } : {}) });
      if (name === 'fs_delete') return;
      if (name === 'fs_write_file') { result = JSON.parse(args.contents); return; }
      throw Error(`unexpected operation ${name}`);
    };
    const require = name => {
      if (name === '../stores/workspace') return { useWorkspaceStore: { getState: () => ({ hydrating: false, tabs, closeTerminalSession: async () => { closes++; } }) } };
      if (name === './closeRequests') return { planCloseRequest };
      if (name === '@tauri-apps/api/core') return { invoke };
      throw Error(`unexpected dependency ${name}`);
    };
    vm.runInNewContext(compiled, { require, exports, console: { info() {}, warn() {} } });
    await exports.tick();
    assert.equal(closes, automatic ? 0 : 1);
    assert.equal(result.ok, !automatic);
    if (automatic) assert.equal(result.reason, 'guard-unavailable');
  }
});

test('a close request names exactly one card and is closed through its own close', () => {
  assert.deepEqual(planCloseRequest(req(), tabs, 2000), { ok: true, tabId: 'tab-a', title: 'Fix the photo upload', request: { requestId: 'req-12345678', paneId: 'terminal-tab-a-p1', by: 'phone', createdAt: 1000 } });
});

test('what cannot be closed cleanly is refused, with the reason', () => {
  assert.equal(planCloseRequest(req({ paneId: 'terminal-tab-x-p9' }), tabs, 2000).reason, 'not-found');
  assert.equal(planCloseRequest(req({ paneId: 'terminal-tab-b-p2' }), tabs, 2000).reason, 'several-terminals');
  assert.equal(planCloseRequest(req(), tabs, 1000 + CLOSE_REQUEST_MAX_AGE_MS + 1).reason, 'expired');
  assert.equal(planCloseRequest(req({ kind: 'spawn' }), tabs, 2000).reason, 'invalid');
  assert.equal(planCloseRequest('not json', tabs, 2000).reason, 'invalid');
  assert.equal(planCloseRequest(req({ requestId: '../../x' }), tabs, 2000).requestId, null, 'a request id never becomes a path');
});

test('the ids the app really stores: full terminal ids, and a helper card not shown yet', () => {
  // Live 2026-10-20: every close came back "no longer has that terminal".
  const live = [
    { id: 'tab-c', title: 'Shown card', terminals: [{ id: 'terminal-tab-c-p4' }] },
    { id: 'tab-d', title: 'Helper not shown yet', terminals: [], splitLayout: { id: 'p5', type: 'terminal' } },
    { id: 'tab-e', title: 'Split, not shown', terminals: [], splitLayout: { type: 'split', children: [{ id: 'p6', type: 'terminal' }, { id: 'p7', type: 'terminal' }] } },
  ];
  assert.equal(planCloseRequest(req({ paneId: 'terminal-tab-c-p4' }), live, 2000).tabId, 'tab-c');
  assert.equal(planCloseRequest(req({ paneId: 'terminal-tab-d-p5' }), live, 2000).tabId, 'tab-d');
  assert.equal(planCloseRequest(req({ paneId: 'terminal-tab-e-p6' }), live, 2000).reason, 'several-terminals');
});

test('the app starts the close loop and closes through closeTerminalSession, the card X path', () => {
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /startCloseRequestLoop\(\);/);
  const loop = fs.readFileSync(new URL('../src/lib/closeRequestLoop.ts', import.meta.url), 'utf8');
  assert.match(loop, /closeTerminalSession\(plan\.tabId, "operator"\)/);
  assert.match(loop, /fs_delete/, 'a request is taken once');
});
