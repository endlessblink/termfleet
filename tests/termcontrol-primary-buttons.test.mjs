import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('TermControl primary buttons (+ new, submit, approve) use Option B Crisp Outline instead of solid orange fill', () => {
  const html = readFileSync(path.join(root, 'termcontrol/app/index.html'), 'utf8');
  assert.match(html, /--btn-primary-bg:#1a1917;/);
  assert.match(html, /--btn-primary-border:rgba\(232,162,131,0\.52\);/);
  assert.match(html, /\.fleet-primary,\.fleetbar \.global-new-agent\{[^}]*background:var\(--btn-primary-bg\)/);
  assert.match(html, /\.bot-head-actions \.head-new\{[^}]*background:var\(--btn-primary-bg\)/);
  assert.match(html, /\.q-submit\{[^}]*background:var\(--btn-primary-bg\)/);
  assert.match(html, /dialog\.room-dialog\.bot-sheet \.room-actions :is\(\.room-next,\.room-create\)\{[^}]*background:var\(--btn-primary-bg\)/);
  assert.match(html, /\.room-actions \.room-create\{background:var\(--btn-primary-bg\)/);
  assert.match(html, /\.composer button\.send\{[^}]*background:var\(--btn-primary-bg\)/);
});
