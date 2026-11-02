import test from 'node:test';
import assert from 'node:assert/strict';
import { ManualConsentBridge, manualConsentPage } from '../bridge/manual-consent.mjs';

const origin = 'https://control.example.test';
const principal = { id: 'owner' };
const req = (owner = principal, method = 'POST') => ({ method, headers: { origin, 'content-type': 'application/json' }, principal: owner });
const item = (overrides = {}) => ({ method: 'item/started', params: {
  threadId: 'thread', turnId: 'turn', item: { id: 'call', type: 'mcpToolCall',
    server: 'in_control_browser_brave', tool: 'browser_session_status', arguments: {}, status: 'inProgress', ...overrides },
} });
const approval = (overrides = {}) => ({ id: 8, method: 'item/tool/requestUserInput', params: {
  threadId: 'thread', turnId: 'turn', itemId: 'call', isBlocking: true,
  autoResolutionMs: null, questions: [{ id: 'mcp_tool_call_approval_call', header: 'Approve app tool call?',
    question: 'Host question', options: [{ label: 'Allow' }, { label: 'Allow for this session' }, { label: 'Cancel' }] }], ...overrides,
} });
function setup(options = {}) {
  let time = 1000;
  const replies = [], calls = [];
  const bridge = new ManualConsentBridge({
    ownerId: 'owner', botId: 'bot', threadId: 'thread', turnId: 'turn',
    server: 'in_control_browser_brave', origin, authenticate: r => r.principal,
    now: () => time, ttlMs: 500, send: response => {
      replies.push(response);
      if (response.result?.answers?.mcp_tool_call_approval_call?.answers?.[0] === 'Allow') calls.push('fake-tool');
    }, ...options,
  });
  const offer = () => { bridge.receive(item()); return bridge.receive(approval()); };
  const answer = (card, choice = 'allow', owner = principal, extra = {}) => bridge.answer(req(owner), {
    requestId: card.requestId, binding: card.binding, choice, ...extra,
  });
  return { bridge, replies, calls, offer, answer, advance: ms => { time += ms; bridge.expire(); } };
}

test('host request stays suspended until exact authenticated Allow, then sends Allow once only', async () => {
  const s = setup(), { card } = s.offer();
  assert.equal(s.calls.length, 0); assert.equal(s.replies.length, 0);
  assert.equal(s.bridge.cards(req(null, 'GET')).status, 401);
  assert.equal(s.bridge.cards(req(principal, 'GET')).body.cards[0].tool, 'browser_session_status');
  assert.equal((await s.answer(card)).status, 200);
  assert.deepEqual(s.calls, ['fake-tool']);
  assert.deepEqual(s.replies, [{ id: 8, result: { answers: { mcp_tool_call_approval_call: { answers: ['Allow'] } } } }]);
  assert.equal((await s.answer(card)).status, 409); assert.equal(s.calls.length, 1);
  assert.equal(s.bridge.cards(req(principal, 'GET')).body.cards.length, 0); s.bridge.close();
});

test('Deny sends only Cancel and never runs fake tool', async () => {
  const s = setup(), { card } = s.offer();
  assert.equal((await s.answer(card, 'deny')).status, 200); assert.deepEqual(s.calls, []);
  assert.deepEqual(s.replies[0].result.answers.mcp_tool_call_approval_call.answers, ['Cancel']);
  assert.equal((await s.answer(card)).status, 409); s.bridge.close();
});

test('wrong owner, unauthenticated caller, text, grant and changed binding cannot approve', async () => {
  const s = setup(), { card } = s.offer();
  for (const owner of [null, { id: 'other' }]) assert.equal((await s.answer(card, 'allow', owner)).status, 401);
  for (const extra of [{ ownerId: 'owner' }, { choice: 'Allow' }, { choice: 'approved' }, { persist: 'session' }, { binding: 'other' }, { arguments: {} }])
    assert.ok((await s.answer(card, 'allow', principal, extra)).status >= 400);
  assert.deepEqual(s.calls, []); assert.deepEqual(s.replies, []);
  assert.equal((await s.answer(card)).status, 200); s.bridge.close();
});

test('same-origin browser POST and JSON required even with valid owner session', async () => {
  const s = setup(), { card } = s.offer(), body = { requestId: card.requestId, binding: card.binding, choice: 'allow' };
  for (const request of [
    { ...req(), method: 'GET' },
    { ...req(), headers: { origin: 'https://evil.test', 'content-type': 'application/json' } },
    { ...req(), headers: { 'content-type': 'application/json' } },
    { ...req(), headers: { origin, 'content-type': 'text/plain' } },
  ]) assert.ok((await s.bridge.answer(request, body)).status >= 400);
  assert.deepEqual(s.calls, []); assert.deepEqual(s.replies, []); s.bridge.close();
});

test('expiry, disconnect, item completion and turn completion invalidate old buttons', async t => {
  for (const mode of ['expiry', 'disconnect', 'item', 'turn']) await t.test(mode, async () => {
    const s = setup(), { card } = s.offer();
    if (mode === 'expiry') s.advance(500);
    if (mode === 'disconnect') s.bridge.close();
    if (mode === 'item') s.bridge.receive({ method: 'item/completed', params: item().params });
    if (mode === 'turn') s.bridge.receive({ method: 'turn/completed', params: { threadId: 'thread', turn: { id: 'turn' } } });
    assert.equal((await s.answer(card)).status, 409); assert.deepEqual(s.calls, []);
    assert.ok(s.replies.every(r => r.result?.answers?.mcp_tool_call_approval_call?.answers?.[0] === 'Cancel')); s.bridge.close();
  });
});

test('exact thread, turn, server, call and schema required from private host stream', () => {
  for (const override of [{ threadId: 'other' }, { turnId: 'old' }, { itemId: 'other' },
    { isBlocking: false }, { autoResolutionMs: 0 }, { questions: [] },
    { questions: [{ id: 'mcp_tool_call_approval_other', options: [{ label: 'Allow' }, { label: 'Cancel' }] }] }]) {
    const s = setup(); s.bridge.receive(item()); assert.equal(s.bridge.receive(approval(override)).ok, false);
    assert.deepEqual(s.calls, []); assert.equal(s.bridge.cards(req(principal, 'GET')).body.cards.length, 0); s.bridge.close();
  }
  for (const override of [{ server: 'other' }, { tool: 'browser_click' }, { arguments: { cookies: 'sensitive-example' } }]) {
    const s = setup(); s.bridge.receive(item(override)); assert.equal(s.bridge.receive(approval()).ok, false);
    assert.deepEqual(s.calls, []); assert.ok(!JSON.stringify(s.bridge.cards(req(principal, 'GET'))).includes('sensitive-example')); s.bridge.close();
  }
  const s = setup(); assert.equal(s.bridge.receive(approval()).ok, false); s.bridge.close();
});

test('allowed rules read supported; altered target or additional capability refused', () => {
  for (const args of [{ url: 'https://www.reddit.com/r/opensource/about/rules' },
    { url: 'https://evil.test' }, { url: 'https://www.reddit.com/r/opensource/about/rules', code: 'click()' }]) {
    const s = setup(); s.bridge.receive(item({ tool: 'browser_read', arguments: args }));
    assert.equal(s.bridge.receive(approval()).ok, Object.keys(args).length === 1 && args.url.includes('reddit.com'));
    assert.deepEqual(s.calls, []); s.bridge.close();
  }
});

test('server-originated elicitation cannot impersonate host approval', () => {
  const s = setup(); s.bridge.receive(item());
  assert.equal(s.bridge.receive({ ...approval(), method: 'mcpServer/elicitation/request', params: {
    threadId: 'thread', turnId: 'turn', serverName: 'in_control_browser_brave', mode: 'form',
    _meta: { codex_approval_kind: 'mcp_tool_call', tool_params: {} }, requestedSchema: { type: 'object', properties: {} },
  } }).handled, false);
  assert.deepEqual(s.calls, []); assert.deepEqual(s.replies, []); s.bridge.close();
});

test('duplicate host request/item and another connection cannot gain another call', async () => {
  const s = setup(), { card } = s.offer(); assert.equal(s.bridge.receive(approval()).ok, false);
  s.bridge.receive(item()); assert.equal(s.bridge.cards(req(principal, 'GET')).body.cards.length, 0);
  assert.equal((await s.answer(card)).status, 409); assert.deepEqual(s.calls, []);
  const other = setup(); other.offer(); assert.equal((await other.answer(card)).status, 409);
  s.bridge.close(); other.bridge.close();
});

test('parallel Allow and uncertain host response never resend or grant remembering', async () => {
  let sends = 0;
  const s = setup({ send: async () => { sends++; throw new Error('private transport detail'); } });
  const { card } = s.offer(), results = await Promise.all([s.answer(card), s.answer(card)]);
  assert.equal(sends, 1); assert.ok(results.every(r => r.status >= 400));
  assert.ok(!JSON.stringify(results).includes('private transport detail')); s.bridge.close();
});

test('HTML provides explicit buttons and no automatic answer or unsafe HTML insertion', () => {
  const html = manualConsentPage(); assert.match(html, /Allow once/); assert.match(html, /Deny/);
  assert.ok(!html.includes('innerHTML')); assert.match(html, /textContent/);
  assert.match(html, /native/); assert.ok(!html.includes('setTimeout'));
});
