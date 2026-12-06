import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function makeCodexFixture(t, { side } = {}) {
  const root = fs.mkdtempSync('/tmp/tf-side-ordinary-arrival-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  for (const [dir, file] of [['.claude', '.credentials.json'], ['.codex', 'auth.json']]) {
    fs.mkdirSync(path.join(home, dir), { recursive: true });
    fs.writeFileSync(path.join(home, dir, file), '{}');
  }
  const socket = path.join(root, 'daemon.sock');
  fs.writeFileSync(socket, '');
  const bins = Object.fromEntries(['claude', 'codex'].map((provider) => {
    const file = path.join(root, provider);
    fs.writeFileSync(file, '#!/bin/sh\nexit 91\n', { mode: 0o700 });
    return [provider, file];
  }));
  const calls = [];
  let releaseFirst;
  const bots = new Bots({
    dir: path.join(root, 'bots'),
    bins,
    checks: { home, socket },
    fill: () => null,
    contextTokens: () => 0,
    notify: () => {},
    side: side || null,
    run: async (_runner, text) => {
      calls.push(text);
      if (calls.length === 1) return new Promise((resolve) => { releaseFirst = resolve; });
      return { text: 'Handled the queued owner follow-up.' };
    },
  });
  bots.codexHome = home;
  bots.requirementsDir = path.join(root, 'requirements');
  const { bot } = bots.create({ name: 'Income-Zen fixture', cwd: root, provider: 'codex', fallback: 'claude' });
  const initial = bots.read(bot.id);
  initial.sessions.codex = 'private-parent-session';
  bots.write(initial);
  return { root, bots, id: bot.id, calls, get releaseFirst() { return releaseFirst; } };
}

test('a mid-turn owner message handed off through sideLoop -> queueForLater is never stuck on ownerAdmissionHold', async (t) => {
  let releaseSide;
  const f = makeCodexFixture(t, {
    side: async () => new Promise((resolve) => { releaseSide = resolve; }),
  });

  // Start an active turn (simulating an ownerWorkflow / busy turn so a follow-up goes to sideAnswer).
  const first = f.bots.send(f.id, 'Check the current bank connection status.', { owner: true, sendId: 'turn-1' });
  assert.equal(first.ok, true);
  for (let i = 0; i < 100 && !f.releaseFirst; i++) await pause(5);
  assert.equal(typeof f.releaseFirst, 'function');

  // Mark the active turn as ownerWorkflow (mirroring a turn where queueStandaloneOwnerRequest / ownerAdmission is skipped).
  f.bots.running.get(f.id).ownerWorkflow = true;

  // Send two follow-up owner messages while busy; both enter sideAnswer -> sideLoop.
  const second = f.bots.send(f.id, 'וזה צריך להיות נגיש וברור וקל לשימוש מהסלולרי בעיקר', { owner: true, sendId: 'turn-2' });
  assert.equal(second.ok, true);
  assert.equal(second.side, true);
  for (let i = 0; i < 100 && !releaseSide; i++) await pause(5);
  assert.equal(typeof releaseSide, 'function');

  const third = f.bots.send(f.id, 'עם תמיכה בדסקטופ', { owner: true, sendId: 'turn-3' });
  assert.equal(third.ok, true);
  assert.equal(third.side, true);

  // Turn 1 finishes BEFORE the side responder finishes (exact Income-Zen race!).
  f.releaseFirst({ text: 'אין צורך לבדוק שוב בזמן שאתה עדיין מוסיף חיבורים.' });
  for (let i = 0; i < 100 && f.bots.running.has(f.id); i++) await pause(5);
  assert.equal(f.bots.running.has(f.id), false);

  // Side responder times out / returns empty, so sideLoop hands both messages to handOn -> queueForLater -> drain.
  releaseSide({ error: 'timed out' });
  for (let i = 0; i < 200 && (f.bots.sides.get(f.id)?.busy || f.bots.running.has(f.id) || f.calls.length < 2); i++) {
    await pause(10);
  }

  const waiting = f.bots.queues.entries(f.id);
  const held = waiting.filter((row) => row.ownerAdmissionHold);
  assert.deepEqual(held, [], `fresh owner messages must not be stuck on ownerAdmissionHold: ${JSON.stringify(held)}`);
  assert.ok(f.calls.length >= 2, `expected follow-up turn to run, got ${f.calls.length} turn(s)`);
  const combined = f.calls.slice(1).join('\n');
  assert.match(combined, /מהסלולרי בעיקר/);
  assert.match(combined, /עם תמיכה בדסקטופ/);
});

test('a mid-turn correction fragment queued via queueForLater after turn end is not held by missingOwnerIntent', async (t) => {
  const f = makeCodexFixture(t, {
    side: async () => ({ text: 'REPLY: ok\nPASS_ON: yes' }),
  });

  const first = f.bots.send(f.id, 'Inspect the first report.', { owner: true, sendId: 'corr-1' });
  assert.equal(first.ok, true);
  for (let i = 0; i < 100 && !f.releaseFirst; i++) await pause(5);
  assert.equal(typeof f.releaseFirst, 'function');

  // Force handOn to hit queueForLater (e.g. steer folder unwritable or turn just finished).
  const origHandOn = f.bots.handOn.bind(f.bots);
  f.bots.handOn = (id, entry, reply) => {
    const receipt = f.bots.queueForLater(id, entry, reply);
    return receipt;
  };
  const corr = f.bots.send(f.id, 'בעצם תתמקד רק במובייל', { owner: true, sendId: 'corr-2' });
  assert.equal(corr.ok, true);
  assert.equal(corr.correction, true);
  f.bots.handOn = origHandOn;

  f.releaseFirst({ text: 'First report checked.' });
  for (let i = 0; i < 200 && (f.bots.running.has(f.id) || f.calls.length < 2); i++) await pause(10);

  const held = f.bots.queues.entries(f.id).filter((row) => row.ownerAdmissionHold);
  assert.deepEqual(held, [], `correction fragment must not be stuck on ownerAdmissionHold: ${JSON.stringify(held)}`);
  assert.ok(f.calls.length >= 2, `expected follow-up turn to run, got ${f.calls.length} turn(s)`);
  assert.match(f.calls.slice(1).join('\n'), /בעצם תתמקד רק במובייל/);
});

test('kick() never alarms on held ownerAdmissionHold rows and never duplicates the 3-minute alarm across restarts', async (t) => {
  const f = makeCodexFixture(t);
  const first = f.bots.send(f.id, 'First task.', { owner: true, sendId: 'kick-1' });
  assert.equal(first.ok, true);
  for (let i = 0; i < 100 && !f.releaseFirst; i++) await pause(5);
  f.releaseFirst({ text: 'Done.' });
  for (let i = 0; i < 100 && f.bots.running.has(f.id); i++) await pause(5);

  // 1. A held waiting row must NEVER trigger the 3-minute "waiting without starting" alarm.
  f.bots.queues.add(f.id, 'held legacy request', { of: first.message.id, ownerAdmissionHold: 'The saved owner request has no confirmed execution admission; its original authority needs review.' });
  f.bots.drain = () => {};
  let clock = Date.now();
  f.bots.now = () => clock;
  f.bots.kick(f.id);
  clock += 5 * 60_000;
  f.bots.kick(f.id);
  assert.equal(
    f.bots.messages(f.id).filter((m) => m.role === 'error' && /waiting more than 3 minutes/.test(m.text)).length,
    0,
    'held rows must not emit the 3-minute waiting alarm'
  );

  // 2. An unheld waiting row emits the alarm ONCE, even after stuckSince/stuckNoted reset (simulating a restart or intervening turn).
  f.bots.queues.add(f.id, 'genuinely stuck unheld request');
  f.bots.kick(f.id);
  clock += 4 * 60_000;
  f.bots.kick(f.id);
  assert.equal(
    f.bots.messages(f.id).filter((m) => m.role === 'error' && /waiting more than 3 minutes/.test(m.text)).length,
    1,
    'unheld stuck row should emit the alarm once'
  );
  // Simulate bridge restart / intervening turn wiping in-memory stuck tracking.
  f.bots.stuckSince.clear();
  f.bots.stuckNoted?.clear();
  f.bots.kick(f.id);
  clock += 4 * 60_000;
  f.bots.kick(f.id);
  assert.equal(
    f.bots.messages(f.id).filter((m) => m.role === 'error' && /waiting more than 3 minutes/.test(m.text)).length,
    1,
    'same stuck waiting row must not emit duplicate 3-minute alarms after restart'
  );
});

test('folder-access consent card does not inherit an unrelated URL from the reply prose', async (t) => {
  const f = makeCodexFixture(t);
  const targetDir = path.join(f.root, 'projects', 'income-zen');
  fs.mkdirSync(targetDir, { recursive: true });
  const first = f.bots.send(f.id, 'תחקור את riseup ותבדוק מה צריך ב־income-zen', { owner: true, sendId: 'access-link-1' });
  assert.equal(first.ok, true);
  for (let i = 0; i < 100 && !f.releaseFirst; i++) await pause(5);
  f.releaseFirst({
    text: `מצאתי הסבר: [ההסבר הרשמי](https://intercom.riseup.co.il/he/articles/6423214)\n\nכדי להתקדם נדרשת גישה לתיקייה.\n[access: ${targetDir}]`,
  });
  for (let i = 0; i < 200 && f.bots.running.has(f.id); i++) await pause(10);

  const botMsg = f.bots.messages(f.id).findLast((m) => m.role === 'bot' && m.question);
  assert.ok(botMsg?.question, 'expected a folder-access question card');
  assert.match(botMsg.question.text, /income-zen/);
  assert.equal(botMsg.question.link, undefined, `folder-access consent card must not scrape prose URLs: ${botMsg.question.link}`);
});

test('a terminally held ownerAdmission row never starves an unheld terminal-agent result waiting behind it', async (t) => {
  const f = makeCodexFixture(t);
  const first = f.bots.send(f.id, 'Start the design task.', { owner: true, sendId: 'starve-1' });
  assert.equal(first.ok, true);
  for (let i = 0; i < 100 && !f.releaseFirst; i++) await pause(5);
  f.releaseFirst({ text: 'Started the design task.' });
  for (let i = 0; i < 100 && f.bots.running.has(f.id); i++) await pause(5);

  // Add a terminally held ownerAdmission row (identity changed / invalid core) AND an unheld terminal-agent result behind it.
  f.bots.queues.add(f.id, 'stale held owner message', {
    of: first.message.id,
    ownerAdmission: {
      version: 1,
      core: {
        botId: f.id,
        messageId: first.message.id,
        messageDigest: '0'.repeat(64),
        wordsDigest: '0'.repeat(64),
        requestIds: ['R-1'],
        generationId: 'stale-generation',
        providerSnapshot: { configuredProvider: 'codex', activeProvider: 'codex', fallback: 'claude' },
        stopId: null,
        expiresAt: Date.now() + 60_000,
      },
      hold: 'Queued owner identity changed; the saved request needs review.',
    },
  });
  const helperEvent = '[Event, not from Noam] The terminal agent you started for "עיצוב כהה ונקי" finished with a preview.';
  f.bots.queues.add(f.id, helperEvent);

  await f.bots.drain(f.id);
  for (let i = 0; i < 200 && (f.bots.running.has(f.id) || f.calls.length < 2); i++) await pause(10);

  assert.equal(f.calls.length, 2, 'finished terminal-agent event must not be starved by a terminally held ownerAdmission row');
  assert.match(f.calls[1], /עיצוב כהה ונקי/);
  // The terminally held owner row remains held and was NOT included in the turn.
  assert.doesNotMatch(f.calls[1], /stale held owner message/);
  const remaining = f.bots.queues.entries(f.id);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].words, 'stale held owner message');
  assert.ok(remaining[0].ownerAdmission?.hold);
});
