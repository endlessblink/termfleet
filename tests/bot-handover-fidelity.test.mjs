import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Bots, freshAtForProvider } from '../termcontrol/bridge/bots.mjs';
import { learnBotFolders } from '../termcontrol/bridge/bot-preflight.mjs';

function initRepo(dir) {
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir, stdio: 'ignore' });
  fs.writeFileSync(path.join(dir, 'README.md'), 'init\n');
  execFileSync('git', ['add', 'README.md'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'Initial commit'], { cwd: dir, stdio: 'ignore' });
  fs.writeFileSync(path.join(dir, 'README.md'), 'dirty\n');
}

test('Codex does not prematurely reset at 15% (~30k tokens); resets at >= 45%', () => {
  assert.equal(freshAtForProvider('claude'), 10);
  assert.equal(freshAtForProvider('codex'), 45);
  assert.equal(freshAtForProvider('agy'), 45);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-codex-thresh-'));
  try {
    let fillPct = 15;
    const bots = new Bots({ dir: path.join(dir, 'bots'), fill: () => fillPct, checks: { home: dir } });
    const { bot } = bots.create({ name: 'desk', provider: 'codex', cwd: dir });
    const b = bots.read(bot.id);
    b.sessions.codex = 'codex-thread-keep';
    bots.write(b);

    bots.freshStartIfFull(bot.id);
    assert.equal(bots.read(bot.id).sessions.codex, 'codex-thread-keep', 'Codex must NOT reset at 15%');
    assert.equal(bots.read(bot.id).handover, undefined);

    fillPct = 46;
    bots.freshStartIfFull(bot.id);
    assert.equal(bots.read(bot.id).sessions.codex, null, 'Codex resets at >= 45%');
    assert.ok(bots.read(bot.id).handover, 'handover packet should be created on reset');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('5 consecutive freshStartIfFull resets preserve 100% of ground truth under 6000 chars', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-5resets-'));
  const repoDir = path.join(dir, 'repo');
  const extraDir = path.join(dir, 'extra');
  fs.mkdirSync(repoDir, { recursive: true });
  fs.mkdirSync(extraDir, { recursive: true });
  initRepo(repoDir);

  try {
    for (const provider of ['claude', 'codex']) {
      let fillPct = 50;
      const bots = new Bots({ dir: path.join(dir, `bots-${provider}`), fill: () => fillPct, checks: { home: dir } });
      const { bot } = bots.create({ name: `bot-${provider}`, provider, cwd: repoDir });
      const b = bots.read(bot.id);
      b.extraRoots = [extraDir];
      b.workOrder = {
        id: 'wo-1',
        state: 'confirmed',
        words: 'Fix login bug',
        checks: [{ text: 'Login button works on mobile', met: false }],
      };
      bots.write(b);
      // S2.164: the git save state comes from the folder helper's look at the bot's folders (each turn and chat
      // open does this in the background); the resets below read what it saw, as a real turn does.
      await learnBotFolders(bots.read(bot.id), { waitForGit: true });

      bots.openWork = () => [
        { id: 'R-101', status: 'open', words: 'UNRESOLVED BUG: login button crashes on tap' },
        { id: 'R-102', status: 'partial', words: 'Add RTL spacing to settings', where: 'pane-helper-9' },
        { id: 'R-103', status: 'blocked', words: 'Deploy preview build' },
      ];
      fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([
        { paneId: 'pane-helper-9', provider: 'agy', task: 'Fix RTL spacing', at: Date.now() },
      ]));
      bots.append(bot.id, { role: 'operator', text: 'תתקן את הבאג של כפתור ההתחברות' });
      bots.append(bot.id, { role: 'bot', text: '', question: { text: 'Which login flow to keep?', options: ['OAuth', 'Magic link'] } });

      let lastHandover = '';
      for (let reset = 1; reset <= 5; reset += 1) {
        const cur = bots.read(bot.id);
        if (provider === 'claude') cur.sessions.claude = { id: `claude-${reset}`, started: true };
        else cur.sessions.codex = `codex-${reset}`;
        bots.write(cur);

        bots.append(bot.id, { role: 'operator', text: `Follow-up turn ${reset}: still checking` });
        bots.freshStartIfFull(bot.id);
        lastHandover = bots.read(bot.id).handover || '';
        assert.ok(lastHandover.length > 0 && lastHandover.length < 6000, `${provider} reset #${reset} handover length=${lastHandover.length} must be < 6000`);
      }

      // After Reset #5: verify 100% of ground truth survived intact
      assert.ok(lastHandover.includes(repoDir), 'cwd must survive 5 resets');
      assert.ok(lastHandover.includes(extraDir), 'extraRoots must survive 5 resets');
      assert.ok(lastHandover.includes('UNRESOLVED BUG: login button crashes on tap'), 'unresolved bug must survive 5 resets');
      assert.ok(lastHandover.includes('R-102'), 'open request R-102 must survive 5 resets');
      assert.ok(lastHandover.includes('R-103'), 'open request R-103 must survive 5 resets');
      assert.ok(lastHandover.includes('Which login flow to keep?'), 'pending question card must survive 5 resets');
      assert.ok(lastHandover.includes('pane-helper-9'), 'live helper terminal must survive 5 resets');
      assert.ok(lastHandover.includes('Login button works on mobile'), 'confirmed workOrder check must survive 5 resets');
      assert.ok(lastHandover.includes('branch=main'), 'git branch must survive 5 resets');
      assert.ok(lastHandover.includes('Initial commit'), 'git commit must survive 5 resets');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
