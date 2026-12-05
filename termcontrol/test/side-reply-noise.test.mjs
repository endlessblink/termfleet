import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { shouldUseSideReply, withPassedOn } from '../bridge/side-reply.mjs';

function makeBots({ run, side }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-side-noise-'));
  const home = path.join(dir, 'home');
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const bots = new Bots({
    dir: path.join(dir, 'bots'),
    run,
    side,
    bins: { codex: 'codex', claude: 'claude' },
    providerGate: () => {},
    checks: { home, socket: path.join(home, 'daemon.sock') },
    notify: () => {},
  });
  return { dir, bots };
}

test('withPassedOn uses concise human queue note and never robotic plumbing', () => {
  const heOut = withPassedOn('העבודה בתהליך.', true, ['מה המצב?']);
  assert.ok(!heOut.includes('עדיין אין אישור שהעובד קרא אותה'));
  assert.ok(heOut.includes('נכנס לתור העבודה.'));

  const enOut = withPassedOn('Working on it.', true, ['What is the status?']);
  assert.ok(!enOut.includes('has not confirmed reading it yet'));
  assert.ok(enOut.includes('Queued for the worker.'));
});

test('shouldUseSideReply skips attachments and slash/work directives, allows status questions', () => {
  assert.equal(shouldUseSideReply('מה המצב?'), true);
  assert.equal(shouldUseSideReply('איפה זה עומד?'), true);
  assert.equal(shouldUseSideReply('למה זה נתקע?'), true);
  assert.equal(shouldUseSideReply('/grill-me'), false);
  assert.equal(shouldUseSideReply('תבדוק את זה /grill-me'), false);
  assert.equal(shouldUseSideReply('תבדוק את התמונות', { pictures: ['/tmp/shot.png'] }), false);
  assert.equal(shouldUseSideReply('תקן את הכפתור במסך'), false);
  assert.equal(shouldUseSideReply('ואז אני רוצה שנחבר את זה לincome zen. תחקור מה זה אומר בעצם'), false);
  assert.equal(shouldUseSideReply('המטרה היא לבנות מערכת שמזכירה את riseup'), false);
});

test('attachments and /grill-me skip LLM side-reply while busy; status question gets instant side answer', async () => {
  let releaseTurn;
  let sideCalls = 0;
  const sideTexts = [];
  const { dir, bots } = makeBots({
    run: async () => new Promise((resolve) => { releaseTurn = () => resolve({ text: 'על מה: עבודה\nבוצע: סיימתי.' }); }),
    side: async (_runner, prompt) => {
      sideCalls += 1;
      sideTexts.push(prompt);
      return { text: 'REPLY: הסוכן בודק את הקבצים כרגע.\nPASS_ON: no' };
    },
  });
  bots.picturesDir = dir;

  try {
    const { bot } = bots.create({ name: 'desk', provider: 'claude', cwd: dir });
    bots.send(bot.id, 'תתחיל לעבוד על המשימה', { owner: true });
    for (let i = 0; i < 50 && !releaseTurn; i += 1) await new Promise((r) => setTimeout(r, 10));
    assert.ok(releaseTurn, 'main turn should be running');

    const imgPath = path.join(dir, 'shot.png');
    fs.writeFileSync(imgPath, 'png');
    const r1 = bots.send(bot.id, 'תסתכל על הצילום הזה', { owner: true, images: [imgPath] });
    assert.equal(r1.queued, true);
    assert.notEqual(r1.side, true, 'attachment message must not trigger LLM side-reply');

    const r2 = bots.send(bot.id, '/grill-me', { owner: true });
    assert.equal(r2.queued, true);
    assert.notEqual(r2.side, true, '/grill-me directive must not trigger LLM side-reply');

    const r3 = bots.send(bot.id, 'מה המצב?', { owner: true });
    assert.equal(r3.side, true, 'status question should trigger side-reply');

    for (let i = 0; i < 50 && !bots.messages(bot.id).some((m) => m.side); i += 1) await new Promise((r) => setTimeout(r, 15));
    assert.equal(sideCalls, 1, 'only the status question should invoke the side LLM');
    const sideReplies = bots.messages(bot.id).filter((m) => m.side);
    assert.equal(sideReplies.length, 1);
    assert.ok(!sideReplies[0].text.includes('עדיין אין אישור שהעובד קרא אותה'));

    releaseTurn();
    for (let i = 0; i < 50 && bots.running.has(bot.id); i += 1) await new Promise((r) => setTimeout(r, 15));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
