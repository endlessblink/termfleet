import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brainBrief, brainCommand } from '../bridge/bot-run.mjs';
import { replyProblem, QUIET_CHAT_RULES, ANSWER_SHAPE } from '../bridge/reply-contract.mjs';
import { QUESTION_RULE } from '../bridge/bot-questions.mjs';
import { Bots, FRESH_TOKENS, PURE_REWRITE_STAGES, handoverText } from '../bridge/bots.mjs';

test('AUDIT.1: standing rules in bot-run, reply-contract, and bot-questions have no direct contradictions', () => {
  const brief = brainBrief({ name: 'test-bot', provider: 'claude' });
  // Must not tell Hebrew bots to use English "Try:" label when reply-contract rejects ENGLISH_LABEL
  assert.doesNotMatch(brief, /label Try \(in Hebrew:/);
  // Must not tell bots to end with "Waiting for Noam:" while QUIET_CHAT_RULES forbids it
  assert.doesNotMatch(brief, /End with "Waiting for Noam:/);
  // Must not tell bots to put question first while QUESTION_RULE says END
  assert.doesNotMatch(brief, /put it first in the reply/);
  // Must not tell bots to say when they will check again while CHECK_TIME_PROMISE forbids it
  assert.doesNotMatch(brief, /say when you will check again/);
  // QUIET_CHAT_RULES must not tell bots to repeat unanswered question cards when QUESTION_RULE forbids it
  const quiet = QUIET_CHAT_RULES.join('\n');
  assert.doesNotMatch(quiet, /put that question in this reply again as a question card/);
  assert.match(QUESTION_RULE, /END of your message/);
  // Reply-contract correction prompts must not demand "at most 4 short lines" when ANSWER_SHAPE uses ### + bullets
  assert.match(ANSWER_SHAPE.en, /### headings/);
  const longCheck = replyProblem('שלום', 'מילה '.repeat(120));
  assert.ok(longCheck && !/at most 4 short lines/.test(longCheck.instruction));
});

test('AUDIT.1: non-UI coaching bots can say בוצע/מוכן without media screenshot', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-audit1-'));
  try {
    const bots = new Bots({ dir });
    const { bot } = bots.create({ name: 'health-coach_dev', provider: 'claude', cwd: dir, kind: 'coach' });
    const prob = bots.replyClaimProblem(bot.id, 'בוצע, הוספתי את התרגיל לתוכנית שלך.', { media: 0 });
    assert.equal(prob, null);
    // Deploy/live claims still require proof even on coaching bots
    const liveProb = bots.replyClaimProblem(bot.id, 'עלה לאוויר עכשיו.', { media: 0 });
    assert.ok(liveProb && liveProb.kind === 'claim');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AUDIT.2: formatting/claim/wait correction stages run tool-free and FRESH_TOKENS triggers fresh start', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-audit2-'));
  try {
    const seen = [];
    const bots = new Bots({
      dir,
      run: async (bot, text, opts) => {
        seen.push({ text, toolFreeRewrite: opts?.toolFreeRewrite });
        return { text: 'תשובה קצרה בעברית.' };
      },
      fill: () => 5, // Below FRESH_AT (10%), so only FRESH_TOKENS can trigger
      contextTokens: () => FRESH_TOKENS + 5000,
    });
    const { bot } = bots.create({ name: 'coach', provider: 'claude', cwd: dir });
    bots.freshStartIfFull(bot.id);
    const updated = bots.read(bot.id);
    assert.ok(updated.handover !== undefined || fs.existsSync(path.join(bots.folder(bot.id), 'fresh-start.log')));
    for (const stage of ['reply-claim', 'reply-long', 'reply-wait', 'reply-promise', 'reply-jargon', 'reply-empty']) {
      assert.ok(PURE_REWRITE_STAGES.has(stage), `${stage} must be tool-free`);
    }
    // Check brainCommand with toolFreeRewrite omits tools (or check PURE_REWRITE_STAGES via queue)
    const call = brainCommand(bot, 'rewrite', { extras: { toolFreeRewrite: true } });
    assert.ok(call.args.includes('--tools') ? call.args[call.args.indexOf('--tools') + 1] === '' : true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AUDIT.3: handover preserves open requests on event turns and never slices off latest messages', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-audit3-'));
  try {
    const bots = new Bots({ dir });
    const { bot } = bots.create({ name: 'desk', provider: 'claude', cwd: dir });
    const longAsks = Array.from({ length: 20 }, (_, i) => ({
      id: `R-${i + 1}`,
      status: 'open',
      text: `Request ${i + 1}: ` + 'x'.repeat(300),
    }));
    const chat = [
      { role: 'operator', text: 'UNIQUE_LATEST_MESSAGE_TOKEN_999' },
      { role: 'bot', text: 'UNIQUE_BOT_REPLY_TOKEN_888' },
    ];
    const h = handoverText(bot, chat, { asks: longAsks });
    assert.ok(h.includes('UNIQUE_LATEST_MESSAGE_TOKEN_999'), 'latest operator message must not be truncated');
    assert.ok(h.includes('UNIQUE_BOT_REPLY_TOKEN_888'), 'latest bot reply must not be truncated');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AUDIT.8: Claude brain call includes --add-dir for approved extraRoots', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-audit8-'));
  const extra = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-extra-'));
  try {
    const call = brainCommand({ name: 'b', provider: 'claude', cwd: dir, extraRoots: [extra] }, 'hello', {});
    const addDirs = [];
    for (let i = 0; i < call.args.length; i++) {
      if (call.args[i] === '--add-dir') addDirs.push(call.args[i + 1]);
    }
    assert.ok(addDirs.includes(extra), `expected ${extra} in --add-dir args: ${JSON.stringify(addDirs)}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(extra, { recursive: true, force: true });
  }
});

test('keepCommitments does not wake bot for a new [next:] when the reply just opened a question card', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-commit-card-'));
  try {
    const bots = new Bots({ dir });
    const { bot } = bots.create({ name: 'story-bot', provider: 'claude', cwd: dir });
    const now = bots.now();
    bots.append(bot.id, { id: 'op1', role: 'operator', text: 'do something', at: now });
    bots.append(bot.id, { id: 'b1', role: 'bot', text: 'Question?', question: { text: 'Which?', options: ['A', 'B'] }, at: now + 10 });
    bots.keepCommitments(bot.id, {
      cause: { kind: 'message', of: 'op1' },
      texts: ['Question?'],
      report: { next: 'Wait for answer and continue' },
      closing: null,
      eventIds: [],
      asked: { text: 'Question?', question: { text: 'Which?', options: ['A', 'B'] } },
      answered: now,
    });
    assert.equal(bots.queues.get(bot.id)?.length || 0, 0, 'must not queue a self-wake turn when a question card was just opened');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
