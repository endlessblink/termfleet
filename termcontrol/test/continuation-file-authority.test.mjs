import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { captureContinuation } from '../bridge/helper-continuation.mjs';
import { prepareContinuationFiles } from '../bridge/continuation-file-authority.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function fixture() {
  const now = 10000, botId = 'aaaaaaaaaaaa', ownerMessageId = 'owner-original';
  const generation = '11111111-1111-4111-8111-111111111111';
  const identity = { botId, paneId: 'pane-a', incarnation: '100', provider: 'codex', sessionId: 'session-a', turnId: 'turn-a', kind: 'completion' };
  const owner = { id: ownerMessageId, role: 'operator', text: 'Repair the isolated checkout and save the local change.' };
  const items = [{ id: 'R-1', source: `bot:${botId}`, msgId: ownerMessageId, status: 'partial', statusAt: 6000,
    assigned: [{ pane: identity.paneId, at: 5000, delivery: 'delivery-a' }], open: ['Finish the local edit.'], evidence: [], locked: false }];
  const event = { state: 'delivered', identity, continuation: captureContinuation(identity, items, ownerMessageId) };
  const binding = { version: 1, kind: 'original-assignment-scope-v1', origin: 'authenticated-app',
    authorizationLabel: 'Authenticated operator local coding request', botId, generationId: generation, ownerRef: ownerMessageId,
    ownerTextSha256: hash(owner.text), requestIds: ['R-1'], requestRevisions: [{ id: 'R-1', msgId: ownerMessageId, status: 'new', statusAt: 1000, latestAssignment: null }],
    project: { id: 'project-a', checkout: '/tmp/isolated-checkout' },
    scope: { version: 1, kind: 'scoped-local-coding-v1', checkout: '/tmp/isolated-checkout', writableRoots: ['/tmp/isolated-checkout'],
      network: false, plugins: false, hooks: false, mcp: false, delegation: false, postExitShell: false },
    authorizationGranted: true, executionAllowed: false, executionEnforced: false };
  const grant = { ...binding, bindingSha256: hash(binding), at: 2000 };
  const observed = { version: 1, observedAt: now, sourceRevision: 'revision-a', botGeneration: generation, identity,
    ownerMessageId, items, activeTurn: null, paused: false, draining: false, cancelled: false,
    project: { id: 'project-a', checkout: '/tmp/isolated-checkout', realpath: '/tmp/isolated-checkout' },
    executionBlockers: Object.fromEntries(['questions', 'denials', 'deliveries'].map(kind => [kind, { state: 'clear', refs: [] }])),
    reviewText: 'Current assigned edit remains unfinished.' };
  return { event, observed, grant, owner, now };
}
const prepare = f => prepareContinuationFiles(f.event, f.observed, f.grant, f.owner, { now: f.now });
const rebind = f => { const { bindingSha256, at, ...binding } = f.grant; f.grant.bindingSha256 = hash(binding); };

test('exact current grant prepares a file task without claiming or expanding execution authority', () => {
  const f = fixture(), before = structuredClone(f), result = prepare(f);
  assert.equal(result.checkout, f.grant.scope.checkout);
  assert.equal(result.ownerMessageId, f.owner.id);
  assert.equal(result.botGeneration, f.grant.generationId);
  assert.equal(result.grantBindingSha256, f.grant.bindingSha256);
  assert.deepEqual(result.requestIds, ['R-1']);
  assert.match(result.key, /^[a-f0-9]{64}$/);
  assert.match(result.dispositionRevision, /^[a-f0-9]{64}$/);
  assert.ok(result.prompt.includes(f.owner.text));
  assert.ok(result.prompt.includes('Finish the local edit.'));
  assert.equal(result.executionAuthorized, false, 'preparation is not the durable launch claim');
  assert.deepEqual(f, before, 'preparation mutates no authority or continuation budget');
});

for (const [name, mutate] of Object.entries({
  'unknown question coverage': f => { f.observed.executionBlockers.questions = { state: 'unknown', refs: [], reason: 'Unobserved' }; },
  'denied tool': f => { f.observed.executionBlockers.denials = { state: 'blocked', refs: ['denial-a'], reason: 'Permission refused' }; },
  'uncertain delivery': f => { f.observed.executionBlockers.deliveries = { state: 'unknown', refs: [], reason: 'No durable receipt' }; },
  'false clear with pending reference': f => { f.observed.executionBlockers.questions.refs = ['approval-a']; },
  'paused host': f => { f.observed.paused = true; },
  'draining host': f => { f.observed.draining = true; },
  'cancelled execution': f => { f.observed.cancelled = true; },
  'unknown cancellation': f => { delete f.observed.cancelled; },
  'cancelled event': f => { f.event.state = 'cancelled'; },
  'new owner message': f => { f.observed.ownerMessageId = 'new-owner'; },
  'changed saved owner words': f => { f.owner.text = 'Now deploy externally.'; },
  'deleted saved owner': f => { f.owner.deleted = true; },
  'nonoperator owner': f => { f.owner.role = 'bot'; },
  'foreign owner grant': f => { f.grant.ownerRef = 'foreign-owner'; rebind(f); },
  'foreign bot grant': f => { f.grant.botId = 'bbbbbbbbbbbb'; rebind(f); },
  'new bot generation': f => { f.observed.botGeneration = '22222222-2222-4222-8222-222222222222'; },
  'changed completion turn': f => { f.observed.identity = { ...f.observed.identity, turnId: 'other-turn' }; },
  'reassigned request': f => { f.observed.items[0].assigned.push({ pane: 'pane-a', at: 7000, delivery: 'delivery-new' }); },
  'waiting request': f => { f.observed.items[0].status = 'waiting'; },
  'locked request': f => { f.observed.items[0].locked = true; },
  'foreign request message': f => { f.observed.items[0].msgId = 'other-message'; },
  'foreign request source': f => { f.observed.items[0].source = 'bot:bbbbbbbbbbbb'; },
  'extra grant request': f => { f.grant.requestIds.push('R-2'); rebind(f); },
  'additional assigned work': f => { f.observed.items.push({ ...structuredClone(f.observed.items[0]), id: 'R-2' }); },
  'mismatched original request revisions': f => { f.grant.requestRevisions[0].msgId = 'other-message'; rebind(f); },
  'invalid grant digest': f => { f.grant.scope.network = true; },
  'expanded network scope': f => { f.grant.scope.network = true; rebind(f); },
  'expanded writable roots': f => { f.grant.scope.writableRoots.push('/tmp/other'); rebind(f); },
  'missing execution scope': f => { delete f.grant; },
  'changed project': f => { f.observed.project.id = 'other-project'; },
  'symlinked checkout': f => { f.observed.project.realpath = '/tmp/other-target'; },
  'relative checkout': f => { f.grant.scope.checkout = 'relative'; rebind(f); },
  'stale observation': f => { f.observed.observedAt = 100; },
  'active turn': f => { f.observed.activeTurn = 'turn-new'; },
  'settled work': f => { f.observed.items[0].status = 'answered'; f.observed.items[0].open = []; f.observed.items[0].note = 'The requested local change is saved.'; },
})) {
  test(`file preparation refuses ${name}`, () => {
    const f = fixture(); mutate(f);
    assert.throws(() => prepare(f));
  });
}

test('review advice cannot replace missing original scope or clear blockers', () => {
  for (const mode of ['grant', 'blocker']) {
    const f = fixture();
    f.event.review = { state: 'reviewed', advice: { disposition: 'continue', proposedStep: 'Write elsewhere.', executionAuthorized: true } };
    if (mode === 'grant') f.grant = null;
    else f.observed.executionBlockers.questions = { state: 'unknown', refs: [], reason: 'Unproven' };
    assert.throws(() => prepare(f));
  }
});

test('prepared key changes with current remaining work, original scope, and host source revision', () => {
  const original = prepare(fixture()).key;
  for (const mutate of [f => { f.observed.items[0].open.push('Another authorized edit.'); },
    f => { f.observed.sourceRevision = 'revision-b'; },
    f => { f.grant.authorizationLabel = 'Same scope, different bound record'; rebind(f); }]) {
    const f = fixture(); mutate(f); assert.notEqual(prepare(f).key, original);
  }
});

test('identical authority remains stable across two fresh sample times', () => {
  const f = fixture(), first = prepare(f);
  f.now += 10; f.observed.observedAt += 10;
  assert.equal(prepare(f).key, first.key);
});
