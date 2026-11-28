import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runBrain } from '../bridge/bot-run.mjs';

// Behaviour, not text: a stand-in provider is really started through the run piece and its output is read back.
function standIn(t, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-run-piece-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, 'provider'), seen = path.join(dir, 'seen.json');
  fs.writeFileSync(bin, `#!/usr/bin/env node\nconst fs=require('node:fs');fs.writeFileSync(${JSON.stringify(seen)},JSON.stringify({args:process.argv.slice(2),bot:process.env.TERMFLEET_BOT_ID,pane:process.env.TERMFLEET_PANE_ID||null}));\nconst say=(o)=>console.log(JSON.stringify(o));\n${body}`, { mode: 0o700 });
  const env = { ...process.env, TERMFLEET_GENTLE_BRAINS: '0', TERMFLEET_PANE_ID: 'terminal-of-the-tester', TC_PROVIDER_STATE_FILE: path.join(dir, 'provider-state.json') };
  return { dir, bin, env, seen: () => JSON.parse(fs.readFileSync(seen, 'utf8')) };
}
const bot = (provider, cwd) => ({ id: 'abcdefabcdef', name: 'Stand-in', provider, cwd, sessions: provider === 'claude' ? { claude: { id: '11111111-1111-4111-8111-111111111111', started: false } } : {} });

test('a stand-in Codex is started, its steps, session and answer are read back', async (t) => {
  const f = standIn(t, `say({type:'thread.started',thread_id:'thread-1'});say({type:'item.started',item:{id:'c1',type:'command_execution',command:'ls'}});say({type:'item.completed',item:{id:'c1',type:'command_execution',exit_code:0,status:'completed'}});say({type:'item.completed',item:{type:'agent_message',text:'The stand-in answer.'}});say({type:'turn.completed'});`);
  const events = [];
  const result = await runBrain(bot('codex', f.dir), 'hello there', { bins: { codex: f.bin }, env: f.env, onEvent: (e) => events.push(e), onUsage: () => {} });
  assert.equal(result.text, 'The stand-in answer.'); assert.equal(result.error, null);
  assert.ok(events.some((e) => e.session === 'thread-1')); assert.ok(events.some((e) => e.activity === 'Checking something')); assert.ok(events.some((e) => e.action?.name === 'command_execution'));
  assert.equal(f.seen().bot, 'abcdefabcdef'); assert.equal(f.seen().pane, null, 'a bot is never tied to the terminal that started it');
  assert.match(f.seen().args.at(-1), /hello there/);
});

test('a stand-in Claude is started with the bot tools, and Stop ends it', async (t) => {
  const f = standIn(t, `say({type:'system',subtype:'init',session_id:'s1',model:'stand-in'});setInterval(()=>{},1000);`);
  let stop;
  const running = runBrain(bot('claude', f.dir), 'wait', { bins: { claude: f.bin }, env: f.env, onStart: (s) => { stop = s; }, onEvent: (e) => { if (e.session) stop(); }, onUsage: () => {} });
  const result = await running;
  assert.equal(result.stopped, true);
  assert.ok(f.seen().args.includes('--allowedTools'), 'the tools a bot has today are passed to the provider');
});

test('a failing stand-in is an error, never an empty answer', async (t) => {
  const f = standIn(t, `console.error('stand-in broke');process.exit(3);`);
  const result = await runBrain(bot('codex', f.dir), 'hello', { bins: { codex: f.bin }, env: f.env, onUsage: () => {} });
  assert.equal(result.text, ''); assert.match(result.error, /stand-in broke/);
});
