import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { brainCommand } from '../bridge/bot-run.mjs';

function makeBotsWithEvidence(run, actionEvidence) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-bloat-'));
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
    actionEvidence,
  });
  return { dir, bots };
}

test('prompt overhead stays under 3500 chars even after 20 completed tool events', async () => {
  const prompts = [];
  const toolEvents = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1,
    bot_id: 'placeholder',
    source_id: `src-${i}`,
    action_id: `act-${i}`,
    kind: 'tool',
    state: 'succeeded',
    terminal_id: null,
    session_id: 'thread-1',
    message_id: null,
    turn_id: 'turn-1',
    tool: 'command_execution',
    result_code: 'tool_returned_success',
    created_at: new Date().toISOString(),
    source_ref: null,
    request_ids: ['R-1'],
  }));

  const actionEvidence = {
    recordActionEvidence() {},
    queryActionEvidence(filters) {
      return toolEvents.map((e) => ({ ...e, bot_id: filters.bot_id })).slice(0, filters.limit || 20);
    },
  };

  const { dir, bots } = makeBotsWithEvidence(async (_runner, text) => {
    prompts.push(String(text));
    return { text: 'על מה: בדיקה\nבוצע: בדקתי.' };
  }, actionEvidence);

  try {
    const { bot } = bots.create({ name: 'desk', provider: 'codex', cwd: dir });
    bots.openWork = () => [{ id: 'R-1', status: 'open', words: 'תבדוק את האפליקציה' }];
    const ownerMsg = 'מה המצב?';
    await bots.turn(bot.id, ownerMsg);

    assert.equal(prompts.length, 1);
    const overhead = prompts[0].length - ownerMsg.length;
    assert.ok(overhead < 3500, `Expected prompt overhead < 3500 chars, got ${overhead}`);
    assert.ok(!prompts[0].includes('tool_returned_success'), 'completed tool_returned_success events must be excluded from prompt');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('session resume ID is persisted on turn 1 and passed on turn 2+', async () => {
  const seenSessions = [];
  let turnCount = 0;
  const { dir, bots } = makeBotsWithEvidence(async (runner, _text, options) => {
    turnCount += 1;
    seenSessions.push(runner.sessions?.codex || null);
    if (turnCount === 1) options?.onEvent?.({ session: 'codex-thread-abc' });
    return { text: 'על מה: המשך\nבוצע: סיימתי.' };
  });

  try {
    const { bot } = bots.create({ name: 'desk', provider: 'codex', cwd: dir });
    bots.send(bot.id, 'הודעה ראשונה', { owner: true });
    for (let i = 0; i < 100 && (bots.running.has(bot.id) || turnCount < 1); i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    await new Promise((r) => setTimeout(r, 20));

    bots.send(bot.id, 'הודעה שנייה', { owner: true });
    for (let i = 0; i < 100 && (bots.running.has(bot.id) || turnCount < 2); i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(seenSessions[0], null);
    assert.equal(seenSessions[1], 'codex-thread-abc');

    const cmd = brainCommand(bots.read(bot.id), 'הודעה שלישית', { bins: { codex: 'codex' } });
    assert.equal(cmd.args[0], 'exec');
    assert.equal(cmd.args[1], 'resume');
    assert.equal(cmd.args[2], 'codex-thread-abc');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
