import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { privateProcessEnvironment, privateProcessSpec } from '../../scripts/lib/private-process-boundary.mjs';

const worker = fileURLToPath(new URL('./fixtures/push-pickup-worker.mjs', import.meta.url));
for (const [mode, title] of [
  ['two-notices', 'two saved notices survive two wakes instead of both becoming the latest'],
  ['wrong-recipient', 'a wake never substitutes a newer notice prepared for another recipient'],
  ['before-show', 'worker restart before display preserves uncertain debt without a second grant'],
  ['after-show', 'worker restart after a lost receipt settles exact positive display readback'],
  ['wrong-readback', 'a matching tag with different identity cannot settle uncertain display debt'],
  ['unsupported', 'a new worker on an old server never fetches global latest'],
  ['signed-out', 'a signed-out wake discloses no personalized notice'],
  ['paused', 'a paused display claim cannot fall back to a generic alert'],
  ['muted', 'a muted display claim cannot fall back to a generic alert'],
  ['uncertain-muted', 'an uncertain muted notice with empty readback cannot create any fallback alert'],
  ['suppressed', 'a durably suppressed transport cannot create any fallback alert'],
  ['registration', 'the extracted signup flow confirms the active worker protocol and keeps the exact epoch'],
  ['click', 'the worker click handler still focuses the chat saved in the displayed notice'],
]) test(title, { timeout: 25000 }, t => {
  const root = fs.mkdtempSync('/tmp/tf-push-pickup-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const spec = privateProcessSpec(process.execPath, [worker, root, mode], { root, env: privateProcessEnvironment(root) });
  const result = spawnSync(spec.command, spec.args, { ...spec.options, stdio: 'pipe', encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 0, result.stderr || result.error?.message || result.stdout);
  const proof = JSON.parse(fs.readFileSync(path.join(root, 'proof.json'), 'utf8'));
  assert.deepEqual(proof.shown.map(row => row.id), proof.expected,
    'the real service worker must present the exact saved notices for its subscription');
  for (const row of proof.shown) assert.deepEqual(row, proof.notes.find(note => note.id === row.id));
});
