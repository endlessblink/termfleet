// Scorecard root fix (manager 28 Nov, after the coach vanished from the scorecard): one reader everywhere, fail loudly.
// - Every bot's chat is read through the app's own reader (scripts/chat-rows.mjs -> chat-store), never a second file reader.
// - A bot it cannot read stops the scorecard with the bot's name; a chat it cannot see is never counted as a quiet one.
// - A copy of the scorecard that differs from the live release's refuses to score his real chats and names the copy to run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const since = (t0) => new Date(t0 - 60_000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const config = (t) => { const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-scorecard-one-')); t.after(() => fs.rmSync(cfg, { recursive: true, force: true })); return cfg; };
const bot = (cfg, id, name) => { const dir = path.join(cfg, 'bots', id); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'bot.json'), JSON.stringify({ id, name })); return dir; };
const run = (cfg, t0, env = {}) => spawnSync('python3', ['scripts/real-use-scorecard.py', '--since', since(t0), '--config', cfg, '--events-db', path.join(cfg, 'none.db')], { cwd: repo, encoding: 'utf8', env: { ...process.env, ...env } });

test('a bot whose record cannot be read stops the scorecard by name; it is never scored as quiet', (t) => {
  const cfg = config(t), t0 = Date.now() - 3_600_000;
  fs.writeFileSync(path.join(bot(cfg, 'a1', 'File bot'), 'chat.jsonl'), JSON.stringify({ id: 'o1', role: 'operator', text: 'hi', at: t0 }) + '\n');
  fs.mkdirSync(path.join(bot(cfg, 'b2', 'Moved bot'), 'record'));   // a record, but no store marker the reader can follow
  const out = run(cfg, t0);
  assert.notEqual(out.status, 0, out.stdout);
  assert.match(out.stderr, /Moved bot|b2/);
  assert.doesNotMatch(out.stdout, /Things Noam would have hit/, 'no total is printed over a chat it could not see');
});

// 28 Nov: Freelance-desk_dev and pc-helper vanished from the scorecard the moment they were removed (moved to bots/archived/),
// though he wrote to them in the window. A removed bot is still a bot he talked to: it is counted, marked "(removed)".
test('a removed bot he wrote to in the window is counted and marked; one it cannot read stops the scorecard by name', (t) => {
  const cfg = config(t), t0 = Date.now() - 3_600_000;
  fs.writeFileSync(path.join(bot(cfg, 'a1', 'Listed bot'), 'chat.jsonl'), JSON.stringify({ id: 'o1', role: 'operator', text: 'hi', at: t0 }) + '\n');
  const shelf = path.join(cfg, 'bots', 'archived');
  fs.mkdirSync(path.join(shelf, 'r2'), { recursive: true });
  fs.writeFileSync(path.join(shelf, 'r2', 'bot.json'), JSON.stringify({ id: 'r2', name: 'Removed bot' }));
  fs.writeFileSync(path.join(shelf, 'r2', 'chat.jsonl'), [{ id: 'o2', role: 'operator', text: 'please check', at: t0 + 1000 }, { id: 'o3', role: 'operator', text: 'and this', at: t0 + 2000 }].map((r) => JSON.stringify(r)).join('\n') + '\n');
  const out = run(cfg, t0);
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /Removed bot \(removed\)\s+2\b/, out.stdout);
  assert.match(out.stdout, /TOTAL\s+3\b/, 'his messages to the removed bot are in the total');
  fs.mkdirSync(path.join(shelf, 'r3', 'record'), { recursive: true });
  fs.writeFileSync(path.join(shelf, 'r3', 'bot.json'), JSON.stringify({ id: 'r3', name: 'Broken removed bot' }));
  const broken = run(cfg, t0);
  assert.notEqual(broken.status, 0, broken.stdout);
  assert.match(broken.stderr, /Broken removed bot|r3/);
});

test('every chat goes through the one reader the app uses', () => {
  const src = fs.readFileSync(path.join(repo, 'scripts/real-use-scorecard.py'), 'utf8');
  assert.doesNotMatch(src, /chat\.read_text|'chat\.jsonl'\)\.read_text|chat\.jsonl['"]\)\s*\.open/, 'no second reader of the old chat file');
  assert.match(src, /chat-rows\.mjs/);
});

test('a copy that differs from the live release refuses to score and names the live copy; the same copy runs', (t) => {
  const cfg = config(t), t0 = Date.now() - 3_600_000;
  fs.writeFileSync(path.join(bot(cfg, 'a1', 'File bot'), 'chat.jsonl'), JSON.stringify({ id: 'o1', role: 'operator', text: 'hi', at: t0 }) + '\n');
  const release = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-live-release-')); t.after(() => fs.rmSync(release, { recursive: true, force: true }));
  fs.mkdirSync(path.join(release, 'scripts'));
  fs.writeFileSync(path.join(release, 'scripts/real-use-scorecard.py'), '# an older scorecard\n');
  const stale = run(cfg, t0, { TF_SCORECARD_CHECK_COPY: '1', TF_LIVE_RELEASE: release });
  assert.equal(stale.status, 2, stale.stdout);
  assert.ok(stale.stderr.includes(path.join(release, 'scripts/real-use-scorecard.py')), stale.stderr);
  fs.copyFileSync(path.join(repo, 'scripts/real-use-scorecard.py'), path.join(release, 'scripts/real-use-scorecard.py'));
  const same = run(cfg, t0, { TF_SCORECARD_CHECK_COPY: '1', TF_LIVE_RELEASE: release });
  assert.equal(same.status, 0, same.stderr);
  assert.match(same.stdout, /File bot/);
});
