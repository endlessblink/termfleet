import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { brainCommand } from '../bridge/bot-run.mjs';
import { questionLanguageProblem } from '../bridge/reply-contract.mjs';

function makeBots(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-correction-'));
  const home = path.join(dir, 'home');
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const bots = new Bots({
    dir: path.join(dir, 'bots'),
    run,
    bins: { codex: 'codex', claude: 'claude' },
    providerGate: () => {},
    checks: { home, socket: path.join(home, 'daemon.sock') },
    notify: () => {},
  });
  return { dir, bots };
}

test('English question card in Hebrew chat includes exact question text and all option labels in held correction', async () => {
  const prompts = [];
  const extrasSeen = [];
  const englishDraft = [
    'על מה: בדיקת הפרויקט',
    '',
    '[question]',
    'Which approach should we use?',
    '1. Fast local fix',
    '2. Full schema migration',
    '3. Keep current behavior',
    '[/question]',
  ].join('\n');
  const hebrewReply = [
    'על מה: בדיקת הפרויקט',
    '',
    '[question]',
    'באיזו גישה להשתמש?',
    '1. תיקון מקומי מהיר',
    '2. מיגרציית סכמה מלאה',
    '3. השארת ההתנהגות הקיימת',
    '[/question]',
  ].join('\n');

  let call = 0;
  const { dir, bots } = makeBots(async (runner, text, options) => {
    call += 1;
    prompts.push(text);
    extrasSeen.push(options?.extras || {});
    if (call === 1) {
      options?.onEvent?.({ session: 'thread-main-123' });
      return { text: englishDraft };
    }
    options?.onEvent?.({ session: 'thread-rewrite-999' });
    return { text: hebrewReply };
  });

  try {
    const { bot } = bots.create({ name: 'desk', provider: 'codex', cwd: dir });
    bots.send(bot.id, 'תבדוק לי את הפרויקט בבקשה', { owner: true });
    for (let i = 0; i < 100 && (bots.running.has(bot.id) || call < 2); i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(call, 2, 'should run original turn then one correction turn');
    const correctionPrompt = prompts[1];
    assert.ok(correctionPrompt.includes('Which approach should we use?'), 'must include held question text');
    assert.ok(correctionPrompt.includes('Fast local fix'), 'must include option 1');
    assert.ok(correctionPrompt.includes('Full schema migration'), 'must include option 2');
    assert.ok(correctionPrompt.includes('Keep current behavior'), 'must include option 3');
    assert.ok(correctionPrompt.includes('[HELD DRAFT — REWRITE THIS, DO NOT REPEAT TOOL WORK]'), 'must include bounded held draft marker');
    assert.equal(extrasSeen[1].toolFreeRewrite, true, 'pure language rewrite must run in toolFreeRewrite mode');
    assert.equal(bots.read(bot.id).sessions?.codex, 'thread-main-123', 'one-shot rewrite must not overwrite main Codex session ID');

    const shown = bots.messages(bot.id).filter((m) => m.role === 'bot' && !m.side);
    assert.equal(shown.length, 1);
    assert.equal(shown[0].question?.text, 'באיזו גישה להשתמש?');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('questionLanguageProblem embeds question text and options directly in instruction', () => {
  const problem = questionLanguageProblem('תבחר אפשרות בבקשה', {
    text: 'Pick a target environment',
    options: ['Staging server', 'Production cluster'],
  });
  assert.ok(problem);
  assert.equal(problem.kind, 'card-language');
  assert.ok(problem.instruction.includes('Pick a target environment'));
  assert.ok(problem.instruction.includes('Staging server'));
  assert.ok(problem.instruction.includes('Production cluster'));
});

test('honest read-only summary in Hebrew is not held by replyClaimProblem', () => {
  const { dir, bots } = makeBots(async () => ({ text: '' }));
  try {
    const { bot } = bots.create({ name: 'desk', provider: 'codex', cwd: dir });
    const problem = bots.replyClaimProblem(bot.id, 'בוצע: מצאתי את הפרויקט וקראתי את החלטותיך');
    assert.equal(problem, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('brainCommand builds fast tool-free low-effort command for toolFreeRewrite', () => {
  const codexCmd = brainCommand(
    { id: 'b1', name: 'desk', provider: 'codex', cwd: '/tmp', sessions: { codex: 't1' } },
    'Rewrite in Hebrew',
    { bins: { codex: 'codex' }, extras: { toolFreeRewrite: true } },
  );
  assert.ok(codexCmd.args.includes('model_reasoning_effort="low"'));
  assert.ok(codexCmd.args.includes('--disable'));
  assert.ok(!codexCmd.args.includes('resume'), 'tool-free rewrite should not reload full resume session');

  const claudeCmd = brainCommand(
    { id: 'b2', name: 'desk', provider: 'claude', cwd: '/tmp', sessions: { claude: { id: 'c1', started: true } } },
    'Rewrite in Hebrew',
    { bins: { claude: 'claude' }, extras: { toolFreeRewrite: true } },
  );
  assert.ok(claudeCmd.args.includes('--tools'));
  assert.ok(claudeCmd.args.includes('low'));
  assert.ok(!claudeCmd.args.includes('--resume'));
});
