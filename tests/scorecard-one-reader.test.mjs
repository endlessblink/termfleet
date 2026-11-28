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
