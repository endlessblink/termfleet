// S2.161 design D (Noam's button, 7 Dec 2026 ~08:40): "לנקות את המסך", the first row of the bot's ⋯ menu. A tap
// hides everything before now from that chat's view; one quiet line stays at the top, "המסך נוקה · הבוט זוכר הכול ·
// להציג שוב", and "להציג שוב" brings it all back. Only a per-chat "cleared at" mark is kept, server-side next to the
// chat's other view state, so it holds across reload and across phone and computer. The conversation record, the
// queue and the bot's memory are never touched; open matters (question cards, the waiting line) are never hidden.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bots } from '../bridge/bots.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE_MODULE = path.join(HERE, '..', 'bridge', 'bot-screen-clear.mjs');
const APP_MODULE = path.join(HERE, '..', 'app', 'clear-screen.mjs');
const INDEX = fs.readFileSync(path.join(HERE, '..', 'app', 'index.html'), 'utf8');
const SERVER = fs.readFileSync(path.join(HERE, '..', 'bridge', 'server.mjs'), 'utf8');

test('the cleared-at mark is kept with the chat\'s view state, shown in the chat view, and never touches the conversation record or the queue', async () => {
  assert.ok(fs.existsSync(BRIDGE_MODULE), 'the bridge keeps a per-chat "cleared at" mark (bot-screen-clear.mjs)');
  const { setScreenCleared, screenClearedAt } = await import(BRIDGE_MODULE);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-clear-'));
  const bots = new Bots({ dir: path.join(root, 'bots'), run: async () => ({ text: 'ok' }) });
  const { bot } = bots.create({ name: 'Calm', cwd: root });
  bots.append(bot.id, { role: 'operator', text: 'תכין לי כמה עיצובים', at: 1000 });
  bots.append(bot.id, { role: 'bot', text: 'הכנתי שלושה', at: 2000 });
  const chatFiles = fs.readdirSync(bots.folder(bot.id)).filter((f) => !/^(screen|read)\.json$/.test(f));
  const before = Object.fromEntries(chatFiles.map((f) => [f, fs.statSync(path.join(bots.folder(bot.id), f)).isFile() ? fs.readFileSync(path.join(bots.folder(bot.id), f), 'utf8') : null]));
  const queueBefore = JSON.stringify(bots.queues.get(bot.id));

  assert.equal(bots.view(bot.id).screenClearedAt, 0, 'a chat never cleared has no mark');
  setScreenCleared(bots.folder(bot.id), 5000);
  assert.equal(screenClearedAt(bots.folder(bot.id)), 5000);
  const view = bots.view(bot.id);
  assert.equal(view.screenClearedAt, 5000, 'every screen (phone and computer, after a reload) reads the same mark from the bridge');
  assert.equal(view.messages.filter((m) => m.role === 'operator' || m.role === 'bot').length, 2, 'the view still carries every message; only the screen hides them');
  for (const [f, text] of Object.entries(before)) if (text !== null) assert.equal(fs.readFileSync(path.join(bots.folder(bot.id), f), 'utf8'), text, `${f} is unchanged`);
  assert.equal(JSON.stringify(bots.queues.get(bot.id)), queueBefore, 'the queue is unchanged');
  setScreenCleared(bots.folder(bot.id), 0);
  assert.equal(bots.view(bot.id).screenClearedAt, 0, '"להציג שוב" removes the mark');
  fs.rmSync(root, { recursive: true, force: true });
});

test('the screen shows only what came after the mark, but open questions are never hidden', async () => {
  assert.ok(fs.existsSync(APP_MODULE), 'the chat screen has its own clear-screen module (app/clear-screen.mjs)');
  const { visibleAfterClear, clearedLineHtml } = await import(APP_MODULE);
  const rows = [
    { id: 'a', role: 'operator', text: 'old', at: 1000 },
    { id: 'q', role: 'bot', text: 'which one?', question: { text: 'which one?', options: ['x', 'y'] }, at: 1500 },
    { id: 'b', role: 'bot', text: 'old answer', at: 2000 },
    { id: 'c', role: 'operator', text: 'new', at: 6000 },
  ];
  assert.deepEqual(visibleAfterClear(rows, 0, new Set()).map((m) => m.id), ['a', 'q', 'b', 'c'], 'no mark: everything shows');
  assert.deepEqual(visibleAfterClear(rows, 5000, new Set(['q'])).map((m) => m.id), ['q', 'c'], 'after the mark only new lines, and the open question stays');
  const line = clearedLineHtml();
  assert.match(line, /המסך נוקה · הבוט זוכר הכול ·/);
  assert.match(line, /<button[^>]*>להציג שוב<\/button>/);
});

test('the row is the first in the bot menu, alone above a divider, and the chat and the bridge are wired to it', () => {
  const menu = INDEX.slice(INDEX.indexOf('function botMenu('), INDEX.indexOf('function generalSettings('));
  assert.ok(menu.includes('clearScreenRowHtml('), 'the ⋯ menu draws the "לנקות את המסך" row');
  assert.ok(menu.indexOf('clearScreenRowHtml(') < menu.indexOf("item('activity'"), 'it is the first row, above "פעילות ואבחון"');
  assert.match(INDEX, /visibleAfterClear\(/, 'the chat draws only what came after the mark');
  assert.match(SERVER, /\/api\/bot\/screen/, 'the bridge has the route that sets and removes the mark');
});
