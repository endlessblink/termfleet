// Q.51 (Noam 17 Dec 2026, "הנראות של הצאטים לא תוקנו בשום צורה?"): on the phone, Claude terminals sitting on the
// folder-trust start screen showed a run-on English dump with only "Stop this helper". The screen below is copied from a
// live terminal that day (claude-fix-life-boat-release): its menu has no digits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startupCard, screenPromptAsk, arrowCursor } from '../bridge/asks.mjs';
import { answerScreenChoice } from '../bridge/send.mjs';
import { localAsk } from '../app/ask-words.mjs';

const folder = '/media/x/life-boat/.worktrees/claude-fix-life-boat-release-20261215-1146';
const screen = (cursorOnYes = false) => [
  ' Accessing workspace:',
  '',
  ` ${folder}`,
  '',
  " Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source project, or work from",
  " your team). If not, take a moment to review what's in this folder first.",
  '',
  " Claude Code'll be able to read, edit, and execute files here.",
  '',
  ' Security guide',
  '',
  cursorOnYes ? '   No, exit' : ' ❯ No, exit',
  cursorOnYes ? ' ❯ Yes, I trust this folder' : '   Yes, I trust this folder',
  '',
  ' Enter to confirm · Esc to cancel',
].join('\n');
const pane = { id: 'terminal-t1', provider: 'claude', cwd: folder };

test('the unnumbered trust menu is read as a menu with both choices', () => {
  const ask = screenPromptAsk(pane, screen());
  assert.ok(ask, 'menu read');
  assert.equal(ask.arrowMenu, true);
  assert.deepEqual(ask.options.map((o) => o.label), ['No, exit', 'Yes, I trust this folder']);
  assert.equal(screenPromptAsk(pane, screen(true)).id, ask.id, 'moving the cursor keeps the same card');
  assert.equal(arrowCursor(screen(), ask.options), 0);
  assert.equal(arrowCursor(screen(true), ask.options), 1);
});

test('the start card is short, Hebrew, Yes first, and Stop is quiet', () => {
  const card = startupCard(pane, screen());
  const he = localAsk(card, true);
  assert.equal(he.title, 'Claude מבקש אישור לעבוד בתיקייה claude-fix-life-boat-release-20261215-1146');
  assert.equal(he.detail, 'הוא יוכל לקרוא, לערוך ולהריץ קבצים בתיקייה הזו.');
  assert.deepEqual(he.options.map((o) => o.label), ['כן, אני סומך על התיקייה', 'לא, לצאת', 'לעצור את העוזר']);
  assert.equal(he.options[2].quiet, true);
  assert.equal(card.id, screenPromptAsk(pane, screen()).id, 'a tap is still checked against the live menu');
  assert.ok(!/Its screen shows|Answer it in the terminal/.test(card.detail), 'no screen dump as the text');
});

test('tapping Yes moves the cursor down and presses Enter only once it sits on Yes', async () => {
  const card = startupCard(pane, screen());
  let state = 'no';
  const sent = [];
  const result = await answerScreenChoice(pane, card, card.options[0].key, {
    screen: async () => state === 'done' ? 'Welcome to Claude Code' : screen(state === 'yes'),
    write: async (data) => { sent.push(data); if (data === '\x1b[B') state = 'yes'; if (data === '\r' && state === 'yes') state = 'done'; },
    pause: async () => {}, live: async () => new Set([pane.id]), record: () => {},
  });
  assert.equal(result.ok, true);
  assert.deepEqual(sent, ['\x1b[B', '\r']);
});

// Q.51 (17 Dec 2026, live on master-plan): the Yes reached Claude, which blanked its screen for a moment while it
// redrew, and the phone was told "The terminal screen is unavailable. The choice may have been sent".
test('a blank frame while Claude redraws after Enter is not an error: the answer is confirmed once the screen shows', async () => {
  const card = startupCard(pane, screen());
  let state = 'no', blanks = 0;
  const result = await answerScreenChoice(pane, card, card.options[0].key, {
    screen: async () => {
      if (state === 'redraw') { if (++blanks >= 3) state = 'done'; return ''; }
      return state === 'done' ? 'Welcome to Claude Code' : screen(state === 'yes');
    },
    write: async (data) => { if (data === '\x1b[B') state = 'yes'; if (data === '\r' && state === 'yes') state = 'redraw'; },
    pause: async () => {}, live: async () => new Set([pane.id]), record: () => {},
  });
  assert.equal(result.ok, true, JSON.stringify(result));
});

test('a stalled start screen with no readable menu gets one short line, not the screen as text', async () => {
  const { startupCard: card } = await import('../bridge/asks.mjs');
  // No stall is recorded for this pane in the test environment, so the card is null; the stall wording is checked in startup-stall-card.test.mjs.
  assert.equal(card({ ...pane, id: 'terminal-none' }, 'loading…'), null);
});
