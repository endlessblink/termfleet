// agentd behaviour, end to end through its HTTP API, with stand-in engines (no AI, no network, no account use).
// The real record writer, the real tool server and real child processes are used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, chmod, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startService } from '../server.mjs';

const FAKE_CLAUDE = new URL('./fake-claude.mjs', import.meta.url).pathname;
const FAKE_CODEX = new URL('./fake-codex.mjs', import.meta.url).pathname;
await chmod(FAKE_CLAUDE, 0o755);
await chmod(FAKE_CODEX, 0o755);
process.env.AGENTD_CLAUDE_BIN = FAKE_CLAUDE;
process.env.AGENTD_CODEX_BIN = FAKE_CODEX;

async function setup(agents) {
  const root = await mkdtemp(join(tmpdir(), 'agentd-test-'));
  const configDir = join(root, 'config'), stateDir = join(root, 'state');
  await mkdir(configDir, { recursive: true });
  for (const a of agents) await mkdir(a.cwd ?? join(root, a.id), { recursive: true });
  const list = agents.map(a => ({ name: a.id, engine: 'claude', rules: 'כתוב בעברית', ...a, cwd: a.cwd ?? join(root, a.id) }));
  await writeFile(join(configDir, 'agents.json'), JSON.stringify({ agents: list }));
  return { root, configDir, stateDir, list };
}

async function boot(env) {
  const service = await startService({ configDir: env.configDir, stateDir: env.stateDir, cardsDir: join(env.root, 'cards'), port: 0 });
  const api = async (method, path, body, token = service.ownerToken) => {
    const res = await fetch(service.url + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() };
  };
  return { service, api };
}

async function until(check, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise(r => setTimeout(r, 50));
  }
}

const chat = async (api, id) => (await api('GET', `/api/agents/${id}/chat`)).body;

test('a message gets an answer, the message closes, and the status shows life at once', async () => {
  const env = await setup([{ id: 'story' }]);
  const { service, api } = await boot(env);
  try {
    const sent = await api('POST', '/api/agents/story/messages', { text: 'שלום' });
    assert.equal(sent.status, 200);
    const now = (await api('GET', '/api/agents')).body.agents[0];
    assert.notEqual(now.status.kind, 'idle', 'he sees it was taken before any answer');
    const view = await until(async () => { const c = await chat(api, 'story'); return c.items.some(i => i.role === 'agent') && c; });
    const mine = view.items.find(i => i.role === 'me');
    assert.equal(mine.text, 'שלום');
    await until(async () => (await chat(api, 'story')).items.find(i => i.role === 'me').state === 'closed');
    assert.match(view.items.find(i => i.role === 'agent').text, /ענית: שלום/);
    await until(async () => (await api('GET', '/api/agents')).body.agents[0].status.kind === 'idle');
  } finally { await service.close(); await rm(env.root, { recursive: true, force: true }); }
});

test('messages sent while it works go into one next turn, numbered (T1)', async () => {
  const env = await setup([{ id: 'story' }]);
  const { service, api } = await boot(env);
  try {
    await api('POST', '/api/agents/story/messages', { text: 'SLOW ראשון' });
    await until(async () => (await api('GET', '/api/agents')).body.agents[0].working);
    await api('POST', '/api/agents/story/messages', { text: 'שני' });
    await api('POST', '/api/agents/story/messages', { text: 'שלישי' });
    const view = await until(async () => { const c = await chat(api, 'story'); return c.items.filter(i => i.role === 'agent').length >= 2 && c; });
    const answers = view.items.filter(i => i.role === 'agent');
    assert.equal(answers.length, 2);
    assert.match(answers[1].text, /\(1\) שני/);
    assert.match(answers[1].text, /\(2\) שלישי/);
  } finally { await service.close(); await rm(env.root, { recursive: true, force: true }); }
});

test('asking Noam is a defined tool: a card with options, then his answer goes back to the agent', async () => {
  const env = await setup([{ id: 'story' }]);
  const { service, api } = await boot(env);
  try {
    await api('POST', '/api/agents/story/messages', { text: 'ASK תכין כפולה' });
    const question = await until(async () => (await chat(api, 'story')).items.find(i => i.role === 'question'));
    assert.deepEqual(question.options, ['גרסה 1', 'גרסה 2']);
    assert.equal(question.open, true);
    await until(async () => (await api('GET', '/api/agents')).body.agents[0].status.kind === 'needs-you');
    const answered = await api('POST', '/api/agents/story/answers', { question: question.id, text: 'גרסה 2' });
    assert.equal(answered.status, 200);
    const view = await until(async () => { const c = await chat(api, 'story'); return c.items.filter(i => i.role === 'agent').length >= 2 && c; });
    assert.match(view.items.filter(i => i.role === 'agent')[1].text, /גרסה 2/);
    const q = view.items.find(i => i.role === 'question');
    assert.equal(q.open, false);
    assert.equal(q.answer, 'גרסה 2');
    const twice = await api('POST', '/api/agents/story/answers', { question: question.id, text: 'גרסה 1' });
    assert.equal(twice.status, 400, 'a question is answered once');
  } finally { await service.close(); await rm(env.root, { recursive: true, force: true }); }
});

test('an engine that stops mid-turn is run once more, told to check what was done (T7)', async () => {
  const env = await setup([{ id: 'story' }]);
  const { service, api } = await boot(env);
  try {
    await api('POST', '/api/agents/story/messages', { text: 'CRASH תבנה' });
    const view = await until(async () => { const c = await chat(api, 'story'); return c.items.some(i => i.role === 'agent') && c; });
    assert.match(view.items.find(i => i.role === 'agent').text, /cut off/);
    assert.ok(!view.items.some(i => i.role === 'notice'), 'no failure shown when the second run succeeds');
  } finally { await service.close(); await rm(env.root, { recursive: true, force: true }); }
});

test('a file the agent shows is served to the chat; other files are not', async () => {
  const env = await setup([{ id: 'story' }]);
  const { service, api } = await boot(env);
  try {
    await api('POST', '/api/agents/story/messages', { text: 'FILE תראה' });
    const answer = await until(async () => (await chat(api, 'story')).items.find(i => i.role === 'agent'));
    assert.equal(answer.files.length, 1);
    assert.equal(answer.files[0].caption, 'כפולה 4');
    const file = await api('GET', `/api/agents/story/file?path=${encodeURIComponent(answer.files[0].path)}`);
    assert.equal(file.status, 200);
    assert.ok(!answer.files[0].path.startsWith(join(env.root, 'story')), 'the chat serves the service\'s own copy, not the bot folder');
    const other = await api('GET', `/api/agents/story/file?path=${encodeURIComponent('/etc/passwd')}`);
    assert.equal(other.status, 404);
  } finally { await service.close(); await rm(env.root, { recursive: true, force: true }); }
});

test('a shown file on a stuck drive never freezes the service: the bot is told, the chat keeps answering', async () => {
  const env = await setup([{ id: 'story' }]);
  process.env.AGENTD_COPY_BIN = new URL('./fake-stuck-cp.mjs', import.meta.url).pathname;
  process.env.AGENTD_FILE_COPY_MS = '1500';
  const { service, api } = await boot(env);
  try {
    await api('POST', '/api/agents/story/messages', { text: 'FILE תראה' });
    await until(async () => (await api('GET', '/api/agents')).body.agents[0].working);
    const started = Date.now();
    const list = await api('GET', '/api/agents');
    assert.equal(list.status, 200);
    assert.ok(Date.now() - started < 500, 'the service answers at once while the drive is stuck');
    const answer = await until(async () => (await chat(api, 'story')).items.find(i => i.role === 'agent'), 10000);
    assert.equal(answer.files.length, 0, 'no broken file is put in the chat');
  } finally {
    delete process.env.AGENTD_COPY_BIN; delete process.env.AGENTD_FILE_COPY_MS;
    await service.close(); await rm(env.root, { recursive: true, force: true });
  }
});

test('Codex through its app server answers the same way', async () => {
  const env = await setup([{ id: 'coder', engine: 'codex' }]);
  const { service, api } = await boot(env);
  try {
    await api('POST', '/api/agents/coder/messages', { text: 'תסדר' });
    const answer = await until(async () => (await chat(api, 'coder')).items.find(i => i.role === 'agent'));
    assert.match(answer.text, /קודקס ענה: תסדר/);
  } finally { await service.close(); await rm(env.root, { recursive: true, force: true }); }
});

test('one agent that cannot start does not stop the others', async () => {
  const env = await setup([{ id: 'broken', engine: 'nope' }, { id: 'story' }]);
  const { service, api } = await boot(env);
  try {
    const list = (await api('GET', '/api/agents')).body;
    assert.deepEqual(list.agents.map(a => a.id), ['story']);
    assert.equal(list.failed[0].id, 'broken');
    await api('POST', '/api/agents/story/messages', { text: 'עובד?' });
    await until(async () => (await chat(api, 'story')).items.some(i => i.role === 'agent'));
  } finally { await service.close(); await rm(env.root, { recursive: true, force: true }); }
});

test('a message in flight when the service stops is answered after it starts again', async () => {
  const env = await setup([{ id: 'story' }]);
  let { service, api } = await boot(env);
  try {
    await api('POST', '/api/agents/story/messages', { text: 'SLOW לפני הפעלה מחדש' });
    await until(async () => (await api('GET', '/api/agents')).body.agents[0].working);
    await service.close();
    ({ service, api } = await boot(env));
    const answer = await until(async () => (await chat(api, 'story')).items.find(i => i.role === 'agent'));
    assert.match(answer.text, /cut off/);
    assert.equal((await chat(api, 'story')).items.filter(i => i.role === 'me').length, 1, 'his message is not duplicated');
  } finally { await service.close(); await rm(env.root, { recursive: true, force: true }); }
});

test('the chat page signs a browser in once with the personal link, then works by cookie', async () => {
  const env = await setup([{ id: 'story' }]);
  const { service } = await boot(env);
  try {
    const page = await fetch(service.url + '/');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /כתוב לבוט/);
    const wrong = await fetch(`${service.url}/?token=nope`, { redirect: 'manual' });
    assert.equal(wrong.status, 200, 'a wrong link just shows the page, signed out');
    const signIn = await fetch(`${service.url}/?token=${service.ownerToken}`, { redirect: 'manual' });
    assert.equal(signIn.status, 302);
    const cookie = signIn.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/);
    const list = await fetch(service.url + '/api/agents', { headers: { cookie: cookie.split(';')[0] } });
    assert.equal(list.status, 200);
  } finally { await service.close(); await rm(env.root, { recursive: true, force: true }); }
});

test('nothing is served without the owner token', async () => {
  const env = await setup([{ id: 'story' }]);
  const { service, api } = await boot(env);
  try {
    assert.equal((await api('GET', '/api/agents', null, 'wrong')).status, 401);
    assert.equal((await api('GET', '/api/health', null, 'wrong')).status, 200);
    const tool = await fetch(`${service.url}/internal/tool`, { method: 'POST', body: '{}', headers: { authorization: 'Bearer nope' } });
    assert.equal(tool.status, 403);
  } finally { await service.close(); await rm(env.root, { recursive: true, force: true }); }
});

test('the desktop map gets one card per bot: working with its step, then idle, and a broken bot shows as failed', async () => {
  const env = await setup([{ id: 'story' }, { id: 'broken', engine: 'nope' }]);
  const { service, api } = await boot(env);
  const cards = async () => { try { return JSON.parse(await readFile(join(env.root, 'cards', 'agentd-cards.json'), 'utf8')).agents; } catch { return null; } };
  try {
    const first = await until(cards);
    assert.equal(first.find(c => c.id === 'broken')?.kind, 'failed');
    await api('POST', '/api/agents/story/messages', { text: 'SLOW בדיקה' });
    const busy = await until(async () => (await cards())?.find(c => c.id === 'story' && c.kind === 'working' && c.line));
    assert.ok(busy.line.length > 0, 'the map card says what it is doing');
    assert.match(busy.chat, /#story$/);
    await until(async () => (await cards())?.find(c => c.id === 'story')?.kind === 'idle', 10000);
  } finally { await service.close(); await rm(env.root, { recursive: true, force: true }); }
});

test('a bot hands work to a terminal helper: the brief goes in a file, the helper shows on the map card, and its status is readable', async () => {
  const env = await setup([{ id: 'story' }]);
  const fake = new URL('./fake-termfleet-child.mjs', import.meta.url).pathname;
  await chmod(fake, 0o755);
  Object.assign(process.env, { AGENTD_CHILD_BIN: fake, FAKE_CHILD_LOG: join(env.root, 'child.log'), XDG_DATA_HOME: join(env.root, 'data') });
  const { service, api } = await boot(env);
  try {
    await api('POST', '/api/agents/story/messages', { text: 'HELPER תכין את כפולה 4' });
    const view = await until(async () => { const c = await chat(api, 'story'); return c.items.some(i => i.role === 'agent') && c; });
    const answer = view.items.find(i => i.role === 'agent').text;
    assert.doesNotMatch(answer, /נכשל/);
    assert.match(answer, /Started "איור כפולה 4"/);
    assert.match(answer, /מצייר את כפולה 4/, 'the bot can read what the helper is doing');
    const call = JSON.parse((await readFile(join(env.root, 'child.log'), 'utf8')).trim());
    for (const flag of ['--provider', '--model', '--effort', '--why', '--task-file', '--cwd']) assert.ok(call.args.includes(flag), `termfleet-child gets ${flag}`);
    assert.equal(call.args[call.args.indexOf('--cwd') + 1], env.list[0].cwd);
    assert.match(call.task, /צייר את כפולה 4/);
    const card = await until(async () => { try { return JSON.parse(await readFile(join(env.root, 'cards', 'agentd-cards.json'), 'utf8')).agents[0].helpers?.[0]; } catch { return null; } });
    assert.equal(card.title, 'איור כפולה 4');
  } finally {
    await service.close(); await rm(env.root, { recursive: true, force: true });
    for (const k of ['AGENTD_CHILD_BIN', 'FAKE_CHILD_LOG', 'XDG_DATA_HOME']) delete process.env[k];
  }
});

test('when the terminal cannot start, the bot is told why instead of waiting', async () => {
  const env = await setup([{ id: 'story' }]);
  const fake = new URL('./fake-termfleet-child.mjs', import.meta.url).pathname;
  Object.assign(process.env, { AGENTD_CHILD_BIN: fake, FAKE_CHILD_LOG: join(env.root, 'child.log'), XDG_DATA_HOME: join(env.root, 'data'), FAKE_CHILD_REFUSE: '1' });
  const { service, api } = await boot(env);
  try {
    await api('POST', '/api/agents/story/messages', { text: 'HELPER תכין' });
    const view = await until(async () => { const c = await chat(api, 'story'); return c.items.some(i => i.role === 'agent') && c; });
    assert.match(view.items.find(i => i.role === 'agent').text, /נכשל .*the app is closed/);
  } finally {
    await service.close(); await rm(env.root, { recursive: true, force: true });
    for (const k of ['AGENTD_CHILD_BIN', 'FAKE_CHILD_LOG', 'XDG_DATA_HOME', 'FAKE_CHILD_REFUSE']) delete process.env[k];
  }
});

test('the phone is woken when a bot waits for Noam or finishes, and not while his screen is open (design E)', async () => {
  const { createServer } = await import('node:http');
  const hits = [];
  const fakePush = createServer((req, res) => { hits.push({ auth: req.headers.authorization, ttl: req.headers.ttl }); res.writeHead(201); res.end(); });
  await new Promise(ok => fakePush.listen(0, '127.0.0.1', ok));
  process.env.AGENTD_PUSH_ALLOW_LOCAL = '1';
  const env = await setup([{ id: 'story' }]);
  const { service, api } = await boot(env);
  try {
    assert.equal((await api('POST', '/api/push/subscribe', { endpoint: 'https://evil.example/x' })).status, 400, 'only real push services');
    const key = (await api('GET', '/api/push/key')).body.key;
    assert.equal(Buffer.from(key, 'base64url').length, 65);
    assert.equal((await api('POST', '/api/push/subscribe', { endpoint: `http://127.0.0.1:${fakePush.address().port}/sub` })).status, 200);
    assert.match(await (await fetch(service.url + '/sw.js')).text(), /showNotification/);

    await api('POST', '/api/agents/story/messages', { text: 'ASK בחר' });
    await until(() => hits.length >= 1);
    assert.match(hits[0].auth, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/);
    const asked = (await api('GET', '/api/notices/latest')).body.notice;
    assert.match(asked.title, /story מחכה לך/);
    assert.equal(asked.body, 'איזו גרסה?');
    assert.equal(asked.url, '/#story');

    await api('POST', '/api/agents/story/messages', { text: 'שלום' });
    await until(async () => (await api('GET', '/api/notices/latest')).body.notice.title.includes('סיים'));
    await until(() => hits.length >= 2); // the notice is saved just before the push leaves
    const before = hits.length;

    await api('POST', '/api/seen', { agent: 'story' });
    await api('POST', '/api/agents/story/messages', { text: 'עוד אחד' });
    await until(async () => (await chat(api, 'story')).items.filter(i => i.role === 'agent').length >= 3);
    await new Promise(r => setTimeout(r, 300));
    assert.equal(hits.length, before, 'no notification while his screen is open');
    assert.equal((await fetch(service.url + '/api/notices/latest')).status, 401, 'the notice text needs his sign-in');
  } finally {
    await service.close(); fakePush.close(); await rm(env.root, { recursive: true, force: true });
    delete process.env.AGENTD_PUSH_ALLOW_LOCAL;
  }
});

test('a bot that goes silent mid-turn shows as stuck and wakes the phone once', async () => {
  const { createServer } = await import('node:http');
  const hits = [];
  const fakePush = createServer((req, res) => { hits.push(1); res.writeHead(201); res.end(); });
  await new Promise(ok => fakePush.listen(0, '127.0.0.1', ok));
  Object.assign(process.env, { AGENTD_PUSH_ALLOW_LOCAL: '1', AGENTD_STALL_MS: '600' });
  const env = await setup([{ id: 'story' }]);
  const { service, api } = await boot(env);
  try {
    await api('POST', '/api/push/subscribe', { endpoint: `http://127.0.0.1:${fakePush.address().port}/sub` });
    await api('POST', '/api/agents/story/messages', { text: 'HANG' });
    await until(async () => (await api('GET', '/api/agents')).body.agents[0].status?.kind === 'stalled', 5000);
    const notice = await until(async () => (await api('GET', '/api/notices/latest')).body.notice);
    assert.match(notice.title, /story נתקע/);
    await until(() => hits.length >= 1);
    await new Promise(r => setTimeout(r, 1500));
    assert.equal(hits.length, 1, 'woken once, not again on every check');
  } finally {
    await service.close(); fakePush.close(); await rm(env.root, { recursive: true, force: true });
    for (const k of ['AGENTD_PUSH_ALLOW_LOCAL', 'AGENTD_STALL_MS']) delete process.env[k];
  }
});

test('Noam switches the bot model in the chat: the next turn uses it, the conversation continues, and it survives a restart', async () => {
  const env = await setup([{ id: 'story' }]);
  let { service, api } = await boot(env);
  const lastAnswer = async n => (await until(async () => { const c = await chat(api, 'story'); const a = c.items.filter(i => i.role === 'agent'); return a.length >= n && a; })).at(-1).text;
  try {
    await api('POST', '/api/agents/story/messages', { text: 'MODEL?' });
    assert.equal(await lastAnswer(1), 'model=default');
    assert.equal((await api('POST', '/api/agents/story/model', { model: 'gpt-nonsense' })).status, 400, 'only models the engine offers');
    const set = await api('POST', '/api/agents/story/model', { model: 'opus' });
    assert.equal(set.status, 200);
    assert.equal((await api('GET', '/api/agents')).body.agents[0].model, 'opus');
    await until(async () => (await api('GET', '/api/agents')).body.agents[0].status.kind === 'idle');
    await api('POST', '/api/agents/story/messages', { text: 'MODEL now?' });
    assert.equal(await lastAnswer(2), 'model=opus');
    await service.close();
    ({ service, api } = await boot(env));
    assert.equal((await api('GET', '/api/agents')).body.agents[0].model, 'opus', 'kept after a restart');
  } finally { await service.close(); await rm(env.root, { recursive: true, force: true }); }
});

test('Noam chooses when the phone is woken: only when a bot waits, or never', async () => {
  const { createServer } = await import('node:http');
  const hits = [];
  const fakePush = createServer((req, res) => { hits.push(1); res.writeHead(201); res.end(); });
  await new Promise(ok => fakePush.listen(0, '127.0.0.1', ok));
  process.env.AGENTD_PUSH_ALLOW_LOCAL = '1';
  const env = await setup([{ id: 'story' }]);
  const { service, api } = await boot(env);
  try {
    await api('POST', '/api/push/subscribe', { endpoint: `http://127.0.0.1:${fakePush.address().port}/sub` });
    assert.equal((await api('GET', '/api/push/key')).body.level, 'all');
    assert.equal((await api('POST', '/api/push/level', { level: 'sometimes' })).status, 400);
    assert.equal((await api('POST', '/api/push/level', { level: 'waits' })).status, 200);
    await api('POST', '/api/agents/story/messages', { text: 'שלום' });
    await until(async () => (await chat(api, 'story')).items.some(i => i.role === 'agent'));
    await new Promise(r => setTimeout(r, 300));
    assert.equal(hits.length, 0, 'a finished answer does not wake the phone on "only when waiting"');
    await api('POST', '/api/agents/story/messages', { text: 'ASK בחר' });
    await until(() => hits.length === 1);
    await api('POST', '/api/push/level', { level: 'none' });
    assert.equal((await api('GET', '/api/push/key')).body.level, 'none');
  } finally {
    await service.close(); fakePush.close(); await rm(env.root, { recursive: true, force: true });
    delete process.env.AGENTD_PUSH_ALLOW_LOCAL;
  }
});

test('a Codex bot gets the same model choice and quota meter as a Claude bot', async () => {
  const env = await setup([{ id: 'coder', engine: 'codex' }]);
  const cache = join(env.root, 'models_cache.json');
  await writeFile(cache, JSON.stringify({ models: [
    { slug: 'gpt-9-sol', display_name: 'GPT-9-Sol', visibility: 'list' }, { slug: 'gpt-9-hidden', visibility: 'hide' },
    { slug: 'gpt-9-astra', display_name: 'GPT-9-Astra', visibility: 'list' }, { slug: 'codex-auto-review', visibility: 'list' },
    { slug: 'gpt-9-luna', display_name: 'GPT-9-Luna', visibility: 'list' }, { slug: 'gpt-8-sol', visibility: 'list' }] }));
  process.env.AGENTD_CODEX_MODELS = cache;
  const { service, api } = await boot(env);
  const agentNow = async () => (await api('GET', '/api/agents')).body.agents[0];
  try {
    assert.deepEqual((await agentNow()).models.map(m => m.id), ['gpt-9-sol', 'gpt-9-astra', 'gpt-9-luna'], 'newest three listed models, hidden and review left out');
    assert.equal((await agentNow()).models[1].hint, 'הכי חזק, המכסה נגמרת מהר');
    assert.equal((await api('POST', '/api/agents/coder/model', { model: 'gpt-8-sol' })).status, 400);
    assert.equal((await api('POST', '/api/agents/coder/model', { model: 'gpt-9-astra' })).status, 200);
    await api('POST', '/api/agents/coder/messages', { text: 'MODEL LIMIT' });
    await until(async () => (await chat(api, 'coder')).items.some(i => i.role === 'agent' && i.text === 'model=gpt-9-astra'));
    const windows = (await agentNow()).status.limit.unifiedWindows;
    assert.deepEqual(windows.secondary, { utilization: 0.82, resetsAt: 1765800000 });
  } finally { delete process.env.AGENTD_CODEX_MODELS; await service.close(); await rm(env.root, { recursive: true, force: true }); }
});

test('a bot added to the settings starts on its own while the running bot keeps working', async () => {
  const env = await setup([{ id: 'story' }]);
  const { service, api } = await boot(env);
  try {
    await api('POST', '/api/agents/story/messages', { text: 'SLOW עבודה ארוכה' });
    await until(async () => (await api('GET', '/api/agents')).body.agents[0].working);
    const settings = JSON.parse(await readFile(join(env.root, 'config', 'agents.json'), 'utf8'));
    settings.agents.push({ ...settings.agents[0], id: 'book', name: 'עוזר הספר' });
    await writeFile(join(env.root, 'config', 'agents.json'), JSON.stringify(settings));
    await until(async () => (await api('GET', '/api/agents')).body.agents.length === 2, 8000);
    await api('POST', '/api/agents/book/messages', { text: 'שלום' });
    await until(async () => (await chat(api, 'book')).items.some(i => i.role === 'agent'));
    await until(async () => (await chat(api, 'story')).items.some(i => i.role === 'agent'), 15000);
    const storyChat = (await chat(api, 'story')).items;
    assert.equal(storyChat.filter(i => i.role === 'agent').length, 1, 'the running bot answered once');
    assert.equal(storyChat.filter(i => i.role === 'notice').length, 0, 'and was never cut off or restarted');
  } finally { await service.close(); await rm(env.root, { recursive: true, force: true }); }
});
