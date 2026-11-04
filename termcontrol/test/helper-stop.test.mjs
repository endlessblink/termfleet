import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { planOwnedHelperStops, interruptOwnedHelpers } from '../bridge/helper-stop.mjs';

function fixture() {
  const snapshot = { botId: 'aaaaaaaaaaaa', generationId: 'generation', stopId: 'stop', ownerMessageId: 'owner', scopes: [{ ownerMessageId: 'owner', issuingTurnId: 'turn', requestIds: ['R-1'] }] };
  const facts = { bot: { generationId: 'generation', coordinationReportStopId: 'stop' }, ownerMessageId: 'owner',
    helpers: [{ paneId: 'pane', at: 10, provider: 'codex', sessionId: 'session', parentCaller: { generationId: 'generation', issuingTurnId: 'turn' } }],
    items: [{ id: 'R-1', source: 'bot:aaaaaaaaaaaa', msgId: 'owner', status: 'assigned', assigned: [{ pane: 'pane', at: 11, delivery: 'delivery' }] }],
    panes: [{ id: 'pane', provider: 'codex', sessionId: 'session', alive: true, turn: 'working' }], otherHelpers: [] };
  return { snapshot, facts };
}

test('owned helper interruption revalidates and sends Escape only, acknowledgement never claims stopped', async () => {
  const {snapshot, facts} = fixture(), sent = [], recorded = [];
  let reads = 0;
  const outcomes = await interruptOwnedHelpers(snapshot, { readFacts: async () => { reads++; return facts; }, interrupt: async request => { sent.push(request); return { ok: true }; }, record: async (_s, rows) => recorded.push(rows) });
  assert.equal(reads, 2);
  assert.deepEqual(sent, [{ type: 'writeSession', id: 'pane', data: '\u001b' }]);
  assert.equal(outcomes[0].state, 'interrupt-requested');
  assert.equal(recorded.length, 1);
});

for (const [name, mutate] of [
  ['followed', f => { f.helpers[0].followed = true; }],
  ['ended', f => { f.helpers[0].ended = 20; }],
  ['wrong owner', f => { f.ownerMessageId = 'new-owner'; }],
  ['wrong generation', f => { f.bot.generationId = 'new-generation'; }],
  ['old parent turn', f => { f.helpers[0].parentCaller.issuingTurnId = 'old-turn'; }],
  ['legacy unknown enrollment', f => { delete f.helpers[0].parentCaller; }],
  ['new live session', f => { f.panes[0].sessionId = 'other-session'; }],
  ['idle terminal', f => { f.panes[0].turn = 'idle'; }],
  ['shared terminal', f => { f.otherHelpers.push({paneId: 'pane'}); }],
  ['unrelated assignment', f => { f.items.push({...f.items[0], id: 'R-2'}); }],
  ['other owner assignment', f => { f.items[0].msgId = 'other-owner'; }],
  ['reassigned', f => { f.items[0].assigned.push({pane: 'other',at:12,delivery:'new'}); }],
]) test(`Stop excludes ${name}`, async () => {
  const {snapshot, facts} = fixture(); mutate(facts);
  assert.equal(planOwnedHelperStops(snapshot, facts).targets.length, 0);
  await interruptOwnedHelpers(snapshot, {readFacts: async () => facts, interrupt: async () => assert.fail('No terminal effect is authorized')});
});

test('ownership changing between selection and host transport prevents input', async () => {
  const {snapshot, facts} = fixture(); let reads = 0;
  const result = await interruptOwnedHelpers(snapshot, {readFacts: async () => { if (++reads === 2) facts.panes[0].sessionId = 'replacement'; return facts; }, interrupt: async () => assert.fail('Stale selection must not interrupt')});
  assert.equal(result[0].state, 'skipped-unverified');
});

test('idle bot delegated scope requires exact sealed helper claim identity', () => {
  const {snapshot, facts} = fixture();
  facts.helpers[0].parentCaller.taskClaimId = 'claim';
  Object.assign(snapshot.scopes[0], { claimId:'claim', helper: structuredClone(facts.helpers[0]) });
  const core = {messageId:snapshot.ownerMessageId,generationId:snapshot.generationId,issuingTurnId:'turn',requestIds:['R-1'],helper:structuredClone(facts.helpers[0])};
  const coreSha256 = createHash('sha256').update(JSON.stringify(core)).digest('hex');
  snapshot.scopes[0].coreSha256 = coreSha256;
  facts.bot.ownerAssignments = {claim:{core,coreSha256}};
  assert.equal(planOwnedHelperStops(snapshot, facts).targets.length, 1);
  facts.helpers[0].parentCaller.taskClaimId = 'another-claim';
  assert.equal(planOwnedHelperStops(snapshot, facts).targets.length, 0);
});
