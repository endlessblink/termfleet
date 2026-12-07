// S2.161 decision A: a card opened inside the waiting sheet keeps the conversation's own styles (mirrored, never copied by hand).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mirrorSelector, mirrorRules } from '../app/sheet-card-styles.mjs';

test('conversation card rules are written for the sheet card holder too; others are left alone', () => {
  assert.equal(mirrorSelector('#main .bot-feed .bot-question>p'), '.wait-home .wm-card .bot-question>p');
  assert.equal(mirrorSelector('main .askresult'), '.wait-home .wm-card .askresult');
  assert.equal(mirrorSelector('body.chat main .bot-feed .bot-q-link .compare-text'), '.wait-home .wm-card .bot-q-link .compare-text');
  assert.equal(mirrorSelector('#main .bot-feed .bot-q-link:is(:hover,:focus-visible), .other'), '.wait-home .wm-card .bot-q-link:is(:hover,:focus-visible)');
  assert.equal(mirrorSelector('.composer textarea'), null, 'a rule outside the conversation is not mirrored');
  assert.equal(mirrorSelector('.mainline .x'), null, 'a class that only starts with "main" is not the conversation');
});

test('media blocks keep their rules inside', () => {
  const rules = [
    { selectorText: '#main .bot-feed .bot-q-link .compare-text', style: { cssText: 'display: none;' } },
    { media: { mediaText: '(max-width: 760px)' }, cssRules: [{ selectorText: 'main .bot-question', style: { cssText: 'padding: 4px;' } }] },
    { selectorText: '.unrelated', style: { cssText: 'color: red;' } },
  ];
  assert.equal(mirrorRules(rules, '.wait-home .wm-card'),
    '.wait-home .wm-card .bot-q-link .compare-text{display: none;}\n@media (max-width: 760px){.wait-home .wm-card .bot-question{padding: 4px;}\n}\n');
});
