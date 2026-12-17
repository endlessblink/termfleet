// Q.51 (17 Dec 2026): two live Claude trust screens Noam tapped on the phone, read exactly as the bridge renders them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startupCard, screenPromptAsk } from '../bridge/asks.mjs';
import { deliveryError } from '../app/delivery-error.mjs';

const screen = (name) => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const pane = (cwd) => ({ id: 'terminal-x', provider: 'claude', sessionId: null, cwd, turn: 'idle' });

test('the trust screen that lists pre-approved tool permissions becomes the trust card, not the stall card', () => {
  const card = startupCard(pane('/p/master-plan'), screen('claude-trust-preapproved.screen.txt'));
  assert.ok(card, 'a card is shown');
  assert.equal(card.he.title, 'Claude מבקש אישור לעבוד בתיקייה master-plan');
  assert.deepEqual(card.options.map((o) => o.label), ['Yes, I trust this folder', 'No, exit', 'Stop this helper']);
  assert.match(card.he.detail, /הרשאות/);
  assert.equal(card.arrowMenu, true);
});

test('the plain trust screen still reads as before', () => {
  const ask = screenPromptAsk(pane('/p/watchpost-7'), screen('claude-trust-plain.screen.txt'));
  assert.deepEqual(ask.options.map((o) => o.label), ['No, exit', 'Yes, I trust this folder']);
});

test('errors on a card are plain Hebrew, never a raw code', () => {
  const he = (message) => deliveryError(message, 'he');
  assert.equal(he('startup_menu_not_open; nothing was sent'), 'התשובה לא נשלחה: המסך של הטרמינל השתנה. אפשר ללחוץ שוב.');
  assert.equal(he('This permission is not verified on the current terminal screen. Your answer was not sent; check the terminal.'), 'התשובה לא נשלחה: המסך של הטרמינל השתנה. אפשר ללחוץ שוב.');
  assert.doesNotMatch(he('agent_input_writer_unavailable'), /[a-z]_[a-z]/);
  assert.match(he('agent_input_writer_unavailable'), /[֐-׿]/);
  assert.equal(deliveryError('startup_menu_not_open; nothing was sent', 'en'), 'Not sent: the terminal screen changed. Tap again to retry.');
});

test('Stop on a start card never waits for a menu match on the screen', () => {
  const server = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /const stopsStartup = payload\.choice === 'stop' && freshAsk\?\.startup === true;\s*\n\s*if \(!stopsStartup && fresh\?\.provider === 'claude'/);
});
