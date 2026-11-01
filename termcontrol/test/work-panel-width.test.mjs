import test from 'node:test';
import assert from 'node:assert/strict';
import { panelCss } from '../app/work-panel.mjs';

test('the request buttons wrap and the cards can shrink, so the right panel never pushes past the window (cut off at 1379px on 1 Nov)', () => {
  assert.match(panelCss, /\.wp-acts\{[^}]*flex-wrap:wrap/);
  assert.match(panelCss, /\.wp-req>div\{[^}]*min-width:0/);
  assert.match(panelCss, /\.wp-acts button\{[^}]*white-space:normal/);
  assert.match(panelCss, /\.wp-req p\{[^}]*overflow-wrap:anywhere/);
});
