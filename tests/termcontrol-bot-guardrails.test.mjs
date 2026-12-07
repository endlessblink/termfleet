import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../termcontrol/bridge/bots.mjs';
import { BOTS_HOME } from '../termcontrol/bridge/bot-run.mjs';
import { learnRequestFolders } from '../termcontrol/bridge/folder-access.mjs';

function makeBots(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-guardrails-'));
  const home = path.join(dir, 'home');
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const bots = new Bots({
    dir: path.join(dir, 'bots'),
    run,
    bins: { codex: 'codex', claude: 'claude' },
    providerGate: () => {},
    checks: { home, socket: path.join(home, 'daemon.sock') },
    notify: () => {},
  });
  assert.equal(bots.ownerWordsBase, path.join(dir, 'bots'), 'synthetic receipts stay private before sending');
  return { dir, bots };
}

test('pasting a valid project path to a default-folder bot auto-binds cwd and extraRoots', async () => {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-project-bind-'));
  const defaultCwd = path.join(BOTS_HOME(), `guardrail-test-${Date.now()}`);
  fs.mkdirSync(defaultCwd, { recursive: true });
  const { dir, bots } = makeBots(async () => ({ text: 'על מה: פרויקט\nבוצע: בדקתי.' }));

  try {
    const { bot } = bots.create({ name: 'desk', provider: 'codex', cwd: defaultCwd });
    const text = `תעבוד על הפרויקט בתיקייה ${projectDir} בבקשה`;
    // S2.164: as the /api/bot/send route does, the folder helper looks at folders typed in the message first.
    await learnRequestFolders('/api/bot/send', { id: bot.id, text }, (id) => bots.read(id));
    bots.send(bot.id, text, { owner: true });
    for (let i = 0; i < 60 && bots.running.has(bot.id); i += 1) await new Promise((r) => setTimeout(r, 10));

    const updated = bots.read(bot.id);
    assert.equal(updated.cwd, projectDir);
    assert.ok((updated.extraRoots || []).includes(projectDir));
    const notes = bots.messages(bot.id).filter((m) => m.role === 'note');
    assert.ok(notes.some((n) => n.text.includes(projectDir) && n.text.includes('חוברה אוטומטית')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(projectDir, { recursive: true, force: true });
    fs.rmSync(defaultCwd, { recursive: true, force: true });
  }
});

test('stop(id) cancels pending retries and reports live child terminals cleanly', async () => {
  let releaseTurn;
  const { dir, bots } = makeBots(async () => new Promise((resolve) => {
    releaseTurn = () => resolve({ text: 'ok' });
  }));
  bots.liveNow = () => new Set(['pane-child-1', 'pane-child-2']);

  try {
    const { bot } = bots.create({ name: 'desk', provider: 'codex', cwd: dir });
    fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([
      { paneId: 'pane-child-1', task: 'Build', cwd: dir, at: Date.now() },
      { paneId: 'pane-child-2', task: 'Test', cwd: dir, at: Date.now() },
    ]));

    bots.send(bot.id, 'תתחיל לעבוד', { owner: true });
    for (let i = 0; i < 50 && !releaseTurn; i += 1) await new Promise((r) => setTimeout(r, 10));
    bots.queues.add(bot.id, 'queued item', { of: 'm1' });

    const res = bots.stop(bot.id);
    assert.equal(res.ok, true);
    assert.equal(res.liveHelpers, 2);
    assert.deepEqual(bots.queues.get(bot.id), []);

    const note = bots.messages(bot.id).filter((m) => m.role === 'note').at(-1);
    assert.ok(note.text.includes('נעצר.'));
    assert.ok(note.text.includes('2 טרמינלים משניים עדיין רצים'));
    assert.deepEqual(note.liveHelpers, ['pane-child-1', 'pane-child-2']);
  } finally {
    releaseTurn?.();
    const { unfinished } = await bots.closeDown({ maxMs: 5000 });
    assert.deepEqual(unfinished, [], 'the released turn finishes before its storage is removed');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('automatic retries are strictly capped at 1 per turn (no retry amplification)', async () => {
  let calls = 0;
  const { dir, bots } = makeBots(async () => {
    calls += 1;
    // Always reply in English to a Hebrew prompt so reply-language fails every time
    return { text: 'The website agent is working on this now and checking all the pages and redirects in detail.' };
  });

  try {
    const { bot } = bots.create({ name: 'desk', provider: 'codex', cwd: dir });
    bots.send(bot.id, 'תבדוק לי בבקשה את האתר עכשיו', { owner: true });
    for (let i = 0; i < 100 && (bots.running.has(bot.id) || calls < 2); i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    await new Promise((r) => setTimeout(r, 40));

    assert.equal(calls, 2, '1 original attempt + at most 1 automatic rewrite');
    const needsYou = bots.messages(bot.id).filter((m) => m.role === 'needs-you');
    assert.equal(needsYou.length, 1, 'second failure must block cleanly for Retry instead of looping');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
