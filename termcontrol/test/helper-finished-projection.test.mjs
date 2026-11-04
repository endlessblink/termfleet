import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { checkBotEvents } from '../bridge/bot-events.mjs';
import { helperEventId } from '../bridge/helper-completions.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-finished-projection-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const open = () => {
    const bots = new Bots({ dir, fill: () => null });
    bots.drain = () => { throw Error('Observation cannot execute a provider turn'); };
    return bots;
  };
  let bots = open();
  const { bot } = bots.create({ name: 'Projection fixture', cwd: dir });
  bots.append(bot.id, { role: 'operator', id: 'request-exact', text: 'Review this helper turn.' });
  const helper = { paneId: 'worker', provider: 'codex', sessionId: 'worker-session', followed: true,
    at: 1, completionEnrollment: { source: 'synthetic-lifecycle', cursor: 0 } };
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([helper]));
  const pane = { id: 'worker', provider: 'codex', sessionId: 'worker-session', alive: true, state: 'working', turn: 'idle', producing: true };
  const completion = { turnId: 'ended-turn', cursor: 10, source: 'synthetic-lifecycle:10', result: 'Synthetic turn result' };
  const lifecycle = (_pane, enrolled) => ({ source: 'synthetic-lifecycle', cursor: 10, activeTurn: null,
    completions: completion.cursor > (enrolled?.cursor ?? 0) ? [completion] : [] });
  const look = () => checkBotEvents({ bots, seen: new Map(), panes: [pane], readAsk: async () => null, readCompletion: lifecycle });
  const rows = () => bots.messages(bot.id).filter(row => row.pane === helper.paneId && row.system === 'finished');
  return { bot, helper, pane, completion, look, rows, get bots() { return bots; }, restart() { bots = open(); } };
}

test('accepted lifecycle completion gets one identity-linked row while aggregate state remains working', async t => {
  const f = fixture(t);
  await f.look();
  const events = Object.entries(f.bots.read(f.bot.id).helperEvents || {});
  assert.equal(events.length, 1, 'exact lifecycle event was accepted');
  assert.equal(f.bots.helpers(f.bot.id)[0].ended > 0, true, 'follow retired after acceptance');
  assert.equal(f.rows().length, 1, 'accepted turn must remain visible even without aggregate idle');
  assert.equal(f.rows()[0].helperCompletionId, events[0][0]);
  assert.match(f.rows()[0].text, /turn ended.*unverified/i);
  f.pane.state = 'idle'; f.pane.producing = false;
  await f.look(); f.restart(); await f.look();
  assert.equal(f.rows().length, 1, 'polling, later idle and restart never duplicate an exact turn');
});

test('restart repairs a missing projection after durable receipt and follow retirement', async t => {
  const f = fixture(t);
  const identity = { botId: f.bot.id, paneId: f.helper.paneId, incarnation: '1', provider: 'codex', sessionId: f.pane.sessionId, turnId: f.completion.turnId, kind: 'completion' };
  const key = JSON.stringify([identity.paneId, identity.incarnation, identity.provider, identity.sessionId]);
  f.bots.acceptHelperEvent(f.bot.id, { identity, text: 'Synthetic recorded turn end', enrollmentKey: key,
    enrollment: { source: 'synthetic-lifecycle', cursor: 10, retireFollow: true, lastResult: f.completion } }, { observationOnly: true });
  f.bots.endFollow(f.bot.id, f.helper.paneId);
  assert.equal(f.rows().length, 0);
  f.restart(); await f.look(); await f.look();
  assert.equal(f.rows().length, 1);
  assert.equal(f.rows()[0].helperCompletionId, helperEventId(identity));
});

test('lifecycle and aggregate idle cannot each publish a row for the same turn', async t => {
  const f = fixture(t);
  f.bots.wake = () => ({ ok: true });
  f.pane.state = 'idle'; f.pane.producing = false;
  await f.look();
  assert.equal(f.rows().length, 1);
  assert.ok(f.rows()[0].helperCompletionId, 'the row is bound to the exact accepted turn');
});

test('a failed projection retries its intact receipt before retiring the follow', async t => {
  const f = fixture(t), append = f.bots.append.bind(f.bots);
  let failed = false;
  f.bots.append = (id, message) => {
    if (message.system === 'finished' && !failed) { failed = true; throw Error('Synthetic failed row write'); }
    return append(id, message);
  };
  await f.look();
  assert.equal(f.rows().length, 0);
  assert.equal(f.bots.helpers(f.bot.id)[0].ended, undefined);
  f.restart(); await f.look(); await f.look();
  assert.equal(f.rows().length, 1);
  assert.ok(f.bots.helpers(f.bot.id)[0].ended);
});

for (const mode of ['foreign-generation', 'new-owner', 'missing-enrollment', 'unresolved-enrollment', 'initializing-enrollment', 'foreign-identity', 'foreign-enrollment-session']) test(`projection refuses ${mode}`, async t => {
  const f = fixture(t);
  const identity = { botId: f.bot.id, paneId: f.helper.paneId, incarnation: '1', provider: 'codex', sessionId: f.pane.sessionId, turnId: f.completion.turnId, kind: 'completion' };
  const key = JSON.stringify([identity.paneId, identity.incarnation, identity.provider, identity.sessionId]);
  const receipt = f.bots.acceptHelperEvent(f.bot.id, { identity, text: 'Synthetic recorded turn end', enrollmentKey: key, enrollment: { source: 'synthetic-lifecycle', cursor: 10 } }, { observationOnly: true });
  f.bots.endFollow(f.bot.id, f.helper.paneId);
  const saved = f.bots.read(f.bot.id);
  if (mode === 'foreign-generation') saved.helperEvents[receipt.eventId].parentIdentity.generationId = 'older-generation';
  if (mode === 'missing-enrollment') saved.helperEnrollments = {};
  if (mode === 'unresolved-enrollment') saved.helperEnrollments[key].unresolved = 'Source identity replaced';
  if (mode === 'initializing-enrollment') saved.helperEnrollments[key].initializing = true;
  if (mode === 'foreign-identity') saved.helperEvents[receipt.eventId].identity.sessionId = 'foreign-session';
  if (mode === 'foreign-enrollment-session') saved.helperEvents[receipt.eventId].enrollmentKey = JSON.stringify([identity.paneId, identity.incarnation, identity.provider, 'foreign-session']);
  f.bots.writeHelperState(saved);
  if (mode === 'new-owner') f.bots.append(f.bot.id, { role: 'operator', id: 'new-request', text: 'Work on a different request.' });
  await f.look();
  assert.equal(f.rows().length, 0);
});
