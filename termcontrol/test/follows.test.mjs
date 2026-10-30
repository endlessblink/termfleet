import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { issueBotCaller, BOT_CALLER_TOKEN_ENV } from '../../scripts/lib/bot-caller.mjs';

import { Bots } from '../bridge/bots.mjs';
import { checkBotEvents, helperState } from '../bridge/bot-events.mjs';
import { endFollows } from '../bridge/follows.mjs';

// Noam 2026-10-21: "למה אתה ממשיך לעדכן על פעולות של בוטים אחרים בלי שנתבקשת?"
const here = path.dirname(fileURLToPath(import.meta.url));

function setup(helpers) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-follow-'));
  const bots = new Bots({ dir: path.join(dir, 'bots'), run: async () => ({}) });
  const { bot } = bots.create({ name: 'Manager', cwd: os.tmpdir() });
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify(helpers));
  const woke = [];
  bots.wake = (id, text) => { woke.push(text); return { ok: true }; };
  return { dir, bots, bot, woke };
}
const turn = (bots, seen, id, t) => checkBotEvents({ bots, seen, panes: [{ id, turn: t }], readAsk: async () => null });

test('a follow wakes the bot once, then ends by itself', async () => {
  const { bots, bot, woke } = setup([{ paneId: 'terminal-p', task: 'paper-bot post', followed: true, at: Date.now() }]);
  const seen = new Map();
  await turn(bots, seen, 'terminal-p', 'working');
  await turn(bots, seen, 'terminal-p', 'idle');
  assert.equal(woke.length, 1);
  assert.match(woke[0], /follow has now ended/);
  assert.ok(bots.helpers(bot.id)[0].ended, 'the follow is marked ended');
  // The followed agent works again later: nobody is woken, nothing reported.
  await turn(bots, seen, 'terminal-p', 'working');
  await turn(bots, seen, 'terminal-p', 'idle');
  assert.equal(woke.length, 1);
  assert.equal(helperState({ helpers: bots.helpers(bot.id) }, [{ id: 'terminal-p', turn: 'working' }]).waitingOn, 0);
});

test('following the same agent twice wakes once', async () => {
  const at = Date.now();
  const { bots, woke } = setup([{ paneId: 'terminal-p', followed: true, at }, { paneId: 'terminal-p', followed: true, at }]);
  const seen = new Map();
  await turn(bots, seen, 'terminal-p', 'working');
  await turn(bots, seen, 'terminal-p', 'idle');
  assert.equal(woke.length, 1);
});

test('an agent the bot started still wakes it each time it finishes', async () => {
  const { bots, woke } = setup([{ paneId: 'terminal-h', task: 'run tests', at: Date.now() }]);
  const seen = new Map();
  // Each real job: a one-look busy flicker is not a job (bot-events.test: "once per job").
  for (const t of ['working', 'idle', 'working', 'working', 'idle']) await turn(bots, seen, 'terminal-h', t);
  assert.equal(woke.length, 2);
});

test('unfollow --all ends only follows; a named agent ends whatever it was', () => {
  const list = [{ paneId: 'a', followed: true }, { paneId: 'b' }, { paneId: 'c', followed: true, ended: 1 }];
  const all = endFollows(list, { all: true, at: 5 });
  assert.equal(all.count, 1);
  assert.deepEqual(all.list.map((h) => h.ended), [5, undefined, 1]);
  assert.equal(endFollows(list, { paneId: 'b', at: 7 }).list[1].ended, 7);
});

test('termfleet-team unfollow stops the wake-ups from inside a bot', t => {
  const config = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-unfollow-'));
  const id = 'abcdefabcdef';
  const folder = path.join(config, 'bots', id);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'helpers.json'), JSON.stringify([
    { paneId: 'terminal-paper', task: 'paper-bot', followed: true, at: 1 },
    { paneId: 'terminal-rough', task: 'rough-cut', followed: true, at: 1 },
    { paneId: 'terminal-mine', task: 'my helper', at: 1 },
  ]));
  const generationId = randomUUID(), issuingTurnId = randomUUID(), sessionId = 'private-follow-session';
  const coordinationScope = { ownerMessageId: 'private-owner', coordinationTurnId: randomUUID(), requestIds: ['R-1'] };
  const bot = { id, name: 'Private follow fixture', provider: 'codex', active: 'codex', generationId,
    sessions: { codex: sessionId }, inflight: { coordination: true, issuingTurnId, coordinationScope } };
  const botFile = path.join(folder, 'bot.json');
  fs.writeFileSync(botFile, JSON.stringify(bot));
  fs.writeFileSync(path.join(folder, 'chat.jsonl'), JSON.stringify({ id: coordinationScope.ownerMessageId, role: 'operator', text: 'Stop the existing follows.' }) + '\n');
  const authority = path.join(config, 'private-callers');
  const receipt = issueBotCaller({ id, name: bot.name, provider: bot.provider, botFolder: folder,
    sessionId, generationId, issuingTurnId, coordinationScope }, { base: authority });
  t.after(() => { receipt.revoke(); fs.rmSync(config, { recursive: true, force: true }); });
  // Only the authority-store location is isolated. The subprocess delegates to
  // the real receipt, generation, turn, owner and session validators unchanged.
  const callerUrl = pathToFileURL(fs.realpathSync(path.join(here, '../../scripts/lib/bot-caller.mjs'))).href;
  const originalUrl = callerUrl + '?private-follow-authority';
  const wrapper = path.join(config, 'private-caller.mjs'), loader = path.join(config, 'private-loader.mjs');
  fs.writeFileSync(wrapper, `export * from ${JSON.stringify(originalUrl)};
import { resolveBotCaller as resolve } from ${JSON.stringify(originalUrl)};
export const resolveBotCaller = (env, options = {}) => resolve(env, { ...options, base: ${JSON.stringify(authority)} });\n`);
  fs.writeFileSync(loader, `import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) { const result = next(specifier, context);
return result.url === ${JSON.stringify(callerUrl)} ? { url: ${JSON.stringify(pathToFileURL(wrapper).href)}, shortCircuit: true } : result; } });\n`);
  const env = { ...process.env, TC_CONFIG_DIR: config, TERMFLEET_BOT_ID: id, TERMFLEET_BOT_NAME: bot.name,
    [BOT_CALLER_TOKEN_ENV]: receipt.token, CODEX_THREAD_ID: sessionId, CODEX_SESSION_ID: sessionId };
  delete env.TERMFLEET_PANE_ID;
  const invoke = (args, callerEnv = env) => spawnSync(process.execPath, ['--import', loader,
    path.join(here, '../../scripts/termfleet-team.mjs'), 'unfollow', ...args], { env: callerEnv, encoding: 'utf8' });
  const cli = (...args) => invoke(args);
  const helpersFile = path.join(folder, 'helpers.json'), originalHelpers = fs.readFileSync(helpersFile);
  const refused = (callerEnv, reason) => { const result = invoke(['--all'], callerEnv);
    assert.notEqual(result.status, 0, reason); assert.match(result.stderr, /Bot caller context/);
    assert.deepEqual(fs.readFileSync(helpersFile), originalHelpers, reason + ' preserves helpers'); };
  refused({ ...env, [BOT_CALLER_TOKEN_ENV]: '' }, 'ID-only attribution is not authority');
  fs.writeFileSync(botFile, JSON.stringify({ ...bot, generationId: randomUUID() }));
  refused(env, 'a stale generation is not authority');
  fs.writeFileSync(botFile, JSON.stringify(bot));
  const one = cli('terminal-paper');
  assert.equal(one.status, 0, one.stderr);
  assert.match(one.stdout, /Stopped following paper-bot/);
  const all = cli('--all');
  assert.match(all.stdout, /Stopped following every agent you follow/);
  const list = JSON.parse(fs.readFileSync(path.join(folder, 'helpers.json'), 'utf8'));
  assert.ok(list[0].ended && list[1].ended);
  assert.equal(list[2].ended, undefined, 'an agent it started is left alone by --all');
  assert.match(cli('--all').stdout, /not following anyone/);
  const settledHelpers = fs.readFileSync(helpersFile);
  receipt.revoke();
  const revoked = invoke(['--all']); assert.notEqual(revoked.status, 0); assert.match(revoked.stderr, /Bot caller context/);
  assert.deepEqual(fs.readFileSync(helpersFile), settledHelpers, 'revoked caller cannot mutate helper history');
  const outsideEnv = { ...env, TERMFLEET_BOT_ID: '', TERMFLEET_BOT_NAME: '', [BOT_CALLER_TOKEN_ENV]: '' };
  assert.notEqual(invoke(['--all'], outsideEnv).status, 0);
});
