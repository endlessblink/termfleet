// A bot whose chat is on the record lives in one place. Old files are left as decoys full of a word that must never come
// out of any route, reach the model, or be touched, while every bot route is called and the bridge's own timers run.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { movedBotBridge, until, sleep } from '../../scripts/lib/moved-bot-bridge.mjs';
import { moveToRecord } from '../bridge/chat-record.mjs';
import { chatStore, parseLines } from '../bridge/chat-store.mjs';
import { withFileMutationLock } from '../../scripts/lib/helper-history.mjs';

const repo = process.env.TC_TEST_SOURCE_ROOT || fileURLToPath(new URL('../../', import.meta.url));
const id = 'aaaabbbbcccc', POISON = 'DECOYWORD';

test('with the bot moved, every old route is served from the record or refused, and no timer reads, wakes or touches the old chat', { timeout: 110000 }, async (t) => {
  const root = fs.mkdtempSync('/tmp/tc-mg-');
  const b = await movedBotBridge({ root, id, automatic: true, fastTimers: true });
  t.after(async () => { await b.stop('SIGKILL').catch(() => {}); await sleep(200); fs.rmSync(root, { recursive: true, force: true }); });
  fs.mkdirSync(b.folder, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(b.folder, 'bot.json'), JSON.stringify({ id, generationId: '00000000-0000-4000-8000-000000000001', name: 'Moved fixture', cwd: b.home, createdAt: Date.now(), watches: [], job: 'fixture' }));
  fs.writeFileSync(path.join(b.config, 'bots/provider-state.json'), JSON.stringify({ version: 1, bots: { [id]: { provider: 'codex', active: 'codex', fallback: null, model: null, sessions: { codex: null, claude: null } } } }));
  fs.writeFileSync(path.join(b.req, 'ledger.jsonl'), '');
  fs.writeFileSync(path.join(b.folder, 'chat.jsonl'), [{ id: 'o1', at: 1, role: 'operator', text: 'RECORDWORD said' }, { id: 'r1', at: 2, role: 'bot', text: 'RECORDWORD answered' }, { id: 'q1', at: 3, role: 'bot', text: 'RECORDWORD asks', question: { text: 'Pick one?', options: ['A', 'B'] } }].map((r) => JSON.stringify(r)).join('\n') + '\n');
  await moveToRecord(b.folder, { approved: true });
  // Decoys: an old chat file that would look newer and unanswered, and the retained copy, both poisoned.
  const decoys = { 'chat.jsonl': [{ id: 'd1', at: Date.now() + 1e6, role: 'operator', origin: 'owner', text: `${POISON} unanswered` }, { id: 'd2', at: Date.now() + 1e6, role: 'bot', text: POISON, question: { text: `${POISON}?`, options: ['X'] } }, { id: 'd3', at: Date.now(), role: 'terminal-ask', pane: 'terminal-x', askId: 'x', text: POISON }], 'chat.before-record.jsonl': [{ id: 'd4', at: 5, role: 'bot', text: POISON }] };
  const state = () => Object.fromEntries(Object.keys(decoys).map((f) => { const p = path.join(b.folder, f), s = fs.statSync(p); return [f, `${createHash('sha256').update(fs.readFileSync(p)).digest('hex')}:${s.mtimeMs}:${s.ino}:${s.size}`]; }));
  for (const [f, rows] of Object.entries(decoys)) { fs.rmSync(path.join(b.folder, f), { force: true }); fs.writeFileSync(path.join(b.folder, f), rows.map((r) => JSON.stringify(r)).join('\n') + '\n'); fs.utimesSync(path.join(b.folder, f), 1000, 1000); }
  const before = state();
  await b.start();

  // Every /api route the server knows, read from its own source, so a new route is covered the day it is added.
  const source = fs.readFileSync(path.join(repo, 'termcontrol/bridge/server.mjs'), 'utf8');
  const routes = [...new Set([...source.matchAll(/'(\/api\/[a-z0-9/-]+)'/g)].map((m) => m[1].replace(/\/$/, '')))];
  assert.ok(routes.length > 60, `the route list was read (${routes.length})`);
  const query = `?id=${id}&bot=${id}&botId=${id}&q=${POISON}&pane=bot:${id}&source=bot:${id}`;
  for (const route of routes) {
    let got;
    if (route === '/api/session-events') { // a stream that never ends: what it says in its first seconds
      const stop = new AbortController(), r = await fetch(b.base + route + query, { headers: { cookie: b.cookie }, signal: stop.signal }); let text = '';
      setTimeout(() => stop.abort(), 1500); try { for await (const part of r.body) text += Buffer.from(part).toString(); } catch { /* stopped */ }
      got = { status: r.status, text }; assert.equal(r.status, 200);
    } else got = await b.http('GET', route + query);
    assert.ok(!got.text.replaceAll(`"q":"${POISON}"`, '').includes(POISON) , `GET ${route} must not show the old chat: ${got.text.slice(0, 200)}`);
  }
  for (const [route, body] of [['/api/bot/question/resolve', { id, questionId: 'q1', resolution: 'dismissed' }], ['/api/bot/question/resolve', { id, questionId: 'd2', resolution: 'dismissed' }], ['/api/bot/retract', { id, msgId: 'd1' }], ['/api/bot/retract', { id, msgId: 'o1' }],
    ['/api/bot/retry', { id }], ['/api/bot/update', { id, job: 'still the fixture' }], ['/api/bot/chat-note', { id, text: 'note' }], ['/api/bot/agent-task', { id, text: 'x' }], ['/api/bot/coordinate', { id, text: 'x' }],
    ['/api/open-link', { url: 'not a link' }], ['/api/browser/start', {}], ['/api/transcribe/prepare', {}], ['/api/cleanup', { items: [] }], ['/api/bot-close', { bot: id, items: [] }],
    ['/api/ask/verdict', { id, botId: id }], ['/api/asks/dismiss', { id, botId: id }], ['/api/trial-chat/message', { id: '00000000-0000-4000-8000-00000000000a', text: 'x', pictures: [] }], ['/api/trial-chat/switch', { action: 'off' }]]) {
    const got = await b.http('POST', route, body);
    assert.ok(!got.text.includes(POISON), `POST ${route}: ${got.text.slice(0, 200)}`);
    if (route.startsWith('/api/trial-chat')) assert.equal(got.status, 404, `${route} is gone`);
  }
  assert.equal((await b.http('GET', '/app/trial/')).status, 404, 'the separate page is gone');
  const shown = (await b.view()).messages;
  assert.ok(shown.some((m) => m.text === 'RECORDWORD answered'));
  assert.ok(shown.find((m) => m.id === 'o1').deleted, 'a delete works on the record');
  assert.equal(chatStore(b.folder).text().includes(POISON), false);
  assert.ok(parseLines(chatStore(b.folder).text()).some((r) => r.role === 'question-resolution' && r.questionId === 'q1'));

  // The engine itself: a turn, then every timer of the bridge (shortened, none skipped) runs on an idle bot that must not be woken by the decoys.
  await b.send('hello MARK-guard'); await until('reply', async () => (await b.view()).messages.some((m) => m.role === 'bot' && m.text?.includes('MARK-guard')));
  await sleep(1500);
  const launched = b.launches().length, ran = () => JSON.parse(fs.readFileSync(path.join(root, 'timers.json'), 'utf8'));
  await until('every timer ran at least five times', () => Object.values(ran()).every((n) => n >= 5), 60000);
  t.diagnostic(`timers (ms asked for: times run): ${JSON.stringify(ran())}`);
  const asked = new Set(Object.keys(ran()).map((k) => Number(k.split(':')[0])));
  for (const ms of [3000, 5000, 10_000, 15_000, 30_000, 60_000, 300_000, 3_600_000, 10_800_000]) assert.ok(asked.has(ms), `a ${ms} ms timer ran`);
  assert.equal(b.launches().length, launched, 'no timer woke the bot');
  assert.ok(!JSON.stringify(b.launches()).includes(POISON), 'the model never saw the old chat');
  assert.deepEqual(state(), before, 'the old files were not changed, not even their times');
  assert.equal(b.state.out.includes(POISON), false);

  // The routes that take the bot away and bring it back: its chat goes and comes with it, still from the record.
  const text = chatStore(b.folder).text();
  const removed = await b.http('POST', '/api/bot-remove', { bot: id }); assert.equal(removed.status, 200, removed.text);
  assert.ok(!fs.existsSync(b.folder)); assert.equal((await b.http('GET', `/api/bot?id=${id}`)).status, 404);
  const restored = await b.http('POST', '/api/bot/restore', { id }); assert.equal(restored.status, 200, restored.text);
  assert.ok(chatStore(b.folder).text().startsWith(text) && !chatStore(b.folder).text().includes(POISON));
  await b.send('back MARK-restored'); await until('reply after restore', async () => (await b.view()).messages.some((m) => m.role === 'bot' && m.text?.includes('MARK-restored')));
  await until('the writer of the restored bot took it', () => !fs.readdirSync(path.join(b.folder, 'record/inbox')).length);
  assert.deepEqual(state(), before);
  const gone = await b.http('POST', '/api/bot/delete', { id }); assert.equal(gone.status, 200, gone.text);
  await sleep(1200); assert.ok(!fs.existsSync(path.join(b.folder, 'record')), 'a deleted bot leaves no record behind');
});

test('nothing opens a bot\'s chat file by itself: the store is the only door in the bridge and in what a bot runs', () => {
  const allowed = { 'termcontrol/bridge/chat-store.mjs': 'the door', 'termcontrol/bridge/bot-groups.mjs': 'group chats, a different folder', 'termcontrol/bridge/owner-exclusive-launch.mjs': 'guarded file read for a bot that is not moved', 'scripts/lib/bot-caller.mjs': 'guarded file read for a bot that is not moved' };
  const files = [...fs.readdirSync(path.join(repo, 'termcontrol/bridge')).map((f) => `termcontrol/bridge/${f}`), 'scripts/termfleet-team.mjs', 'scripts/termfleet-memory.mjs', 'scripts/termfleet-asks.mjs', 'scripts/lib/bot-caller.mjs', 'scripts/lib/scope-sources.mjs'].filter((f) => f.endsWith('.mjs'));
  const found = files.filter((f) => fs.readFileSync(path.join(repo, f), 'utf8').split('\n').some((l) => /['"`/]chat\.jsonl['"`]/.test(l.replace(/\/\/.*$/, '').replace(/^\s*\*.*/, ''))));
  assert.deepEqual(found.filter((f) => !allowed[f]), []);
  const launch = fs.readFileSync(path.join(repo, 'termcontrol/bridge/owner-exclusive-launch.mjs'), 'utf8');
  assert.match(launch, /onRecord\(bots\.folder\(id\)\)\?bots\.chat\(id\)\.strictText\(\):readOwnerLaunchSource\(chatFile/, 'the old file is read only for a bot that is not moved');
});

test('the lock a write holds is the lock of the store it writes to, also when the chat moves while it waits', async (t) => {
  const { Bots } = await import('../bridge/bots.mjs');
  const dir = fs.mkdtempSync('/tmp/tc-ml-'); t.after(async () => { await sleep(100); fs.rmSync(dir, { recursive: true, force: true }); });
  const bots = new Bots({ dir, panesNow: async () => [], run: async () => ({ text: 'x' }) });
  bots.write({ id, generationId: '00000000-0000-4000-8000-000000000001', name: 'F', watches: [], sessions: {} }, { create: true });
  bots.append(id, { role: 'operator', text: 'one' });
  await moveToRecord(bots.folder(id), { approved: true });
  bots.append(id, { role: 'event', text: 'two' });
  withFileMutationLock(path.join(bots.folder(id), 'chat.jsonl'), () => bots.append(id, { role: 'event', text: 'three' })); // the old lock no longer matters
  assert.deepEqual(bots.messages(id).map((m) => m.text), ['one', 'two', 'three']);
  assert.throws(() => withFileMutationLock(chatStore(bots.folder(id)).lock, () => { throw new Error('held'); }), /held/);
});
