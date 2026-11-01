// Noam 2026-11-01 (R-21718..21): "I want all taps accessible through the bots", "there is nothing to click anyway": Codex's folder-trust question showed as raw text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { screenPromptAsk } from '../bridge/asks.mjs';
const screen = [
  '> Ask Codex to do anything', '? for shortcuts', '~/TermFleet/bots/pc-helper', '',
  'Folder access', '/home/endlessblink/TermFleet/bots/pc-helper',
  'Trust this folder? Codex can read, edit, and run files here, subject to your permission settings. Folder settings can run code',
  'automatically, even without a model request. Continue only if you trust these files. Your trust decision will be saved.',
  '', '› 1. Trust and continue', '  2. Quit', '', 'enter continue · esc quit',
].join('\n');
test('the Codex folder-trust question becomes a card with its two choices as buttons', () => {
  const ask = screenPromptAsk({ id: 'terminal-x' }, screen);
  assert.ok(ask, 'a card is made');
  assert.deepEqual(ask.options.map((o) => [o.key, o.label]), [['1', 'Trust and continue'], ['2', 'Quit']]);
  assert.match(ask.title, /Trust this folder/);
});
test('text with no menu under it is still not a card', () => {
  assert.equal(screenPromptAsk({ id: 'terminal-x' }, 'Trust this folder? done\nenter continue · esc quit'), null);
});
