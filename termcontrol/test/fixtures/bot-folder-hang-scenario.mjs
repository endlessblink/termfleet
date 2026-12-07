// S2.164 / TF-265 proof scenario. Runs INSIDE a private user + network + mount namespace made by
// bot-folder-hang-process.test.mjs (never on its own): a real bridge from this checkout, two bots, and one bot's
// extra folder that stops answering (fixtures/hang-folder.py). Prints one JSON line with what happened.
//
// What a person sees on 7 Dec, replayed: he opens the bot whose folder is on the hung drive, then opens another
// bot and asks it something. Before the fix the whole bridge froze on the first bot's folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

if (process.env.TF_HANG_SANDBOX !== '1') { console.error('refusing: run only through bot-folder-hang-process.test.mjs'); process.exit(2); }
const HERE = path.dirname(fileURLToPath(import.meta.url));
const server = process.env.TF_HANG_SERVER || path.resolve(HERE, '..', '..', 'bridge', 'server.mjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-hang-'));
process.env.TF_HANG_ROOT = root;
const out = { steps: [] };
const step = (name, data = {}) => out.steps.push({ name, at: Date.now(), ...data });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const timed = async (promise, ms) => { let timer; try { return await Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error(`no answer within ${ms} ms`)), ms); })]); } finally { clearTimeout(timer); } };

let bridge, hang, daemon;
try {
  const cfg = path.join(root, 'cfg'), home = path.join(root, 'home'), calmDir = path.join(root, 'calm'), bookDir = path.join(root, 'book'), drive = path.join(root, 'drive', 'Book For Kids');
  for (const d of [cfg, home, calmDir, bookDir, drive, path.join(home, '.codex')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}', { mode: 0o600 });
  fs.writeFileSync(path.join(drive, 'page.png'), 'not really a picture');
  fs.writeFileSync(path.join(cfg, 'automatic-actions.paused'), 'Private fixture remains paused.');
  // Stand-in Codex: answers after half a second, echoing the owner's words. No model is called.
  const brain = path.join(root, 'codex.mjs');
  fs.writeFileSync(brain, `#!/usr/bin/env node
const argv = process.argv.slice(2);
const id = argv[1] === 'resume' ? argv[2] : 'hang-thread-' + process.pid;
const words = String(argv[argv.length - 1] || '');
const asked = (words.match(/בדיקה \\d+/) || ['בדיקה'])[0];
console.log(JSON.stringify({ type: 'thread.started', thread_id: id }));
setTimeout(() => {
  console.log(JSON.stringify({ type: 'item.completed', item: { id: 'm', type: 'agent_message', text: 'קיבלתי את ' + asked + ': יש 3 הכנסות החודש, יחד 15,550 ₪.' } }));
  console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } }));
}, 500);
`, { mode: 0o755 });
  // Stand-in terminal service: no terminals.
  const socket = path.join(root, 'd.sock');
  daemon = net.createServer((c) => { let raw = ''; c.on('data', (k) => { raw += k; }); c.on('error', () => {}); c.on('end', () => { let r = {}; try { r = JSON.parse(raw); } catch {} c.end(JSON.stringify({ type: r.type === 'listSessions' ? 'sessions' : r.type, sessions: [], reachable: true })); }); });
  await new Promise((r) => daemon.listen(socket, r));
  const reserve = net.createServer(); await new Promise((r) => reserve.listen(0, '127.0.0.1', r)); const port = reserve.address().port; await new Promise((r) => reserve.close(r));
  const origin = `http://127.0.0.1:${port}`;
  let log = '';
  bridge = spawn(process.execPath, [server], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, HOME: home, TC_CONFIG_DIR: cfg, TC_BOTS_HOME: path.join(root, 'bots-home'), TC_HOST: '127.0.0.1', TC_PORT: String(port),
    TC_BOT_CHECK_HOME: home, TC_CODEX_HOME: home, TC_CODEX_BIN: brain, TC_CLAUDE_BIN: '/bin/false', TERMFLEET_DAEMON_SOCKET: socket, TERMFLEET_GENTLE_BRAINS: '0',
    XDG_CONFIG_HOME: path.join(root, 'xdg'), XDG_DATA_HOME: path.join(root, 'data'), XDG_RUNTIME_DIR: path.join(root, 'run'), XDG_CACHE_HOME: path.join(root, 'cache'), TERMFLEET_REQ_DIR: path.join(root, 'requests'),
    TC_UPLOAD_DIR: path.join(root, 'up'), TC_PAUSE_AUTOMATIC_ACTIONS: '1', TC_NO_AGENT_HEALTH: '1', TC_NO_CANARY: '1', TC_NO_TERMINAL_HEALTH: '1', TC_NO_WATCHDOG: '1', TC_NO_AUTO_CLEANUP: '1', TC_NO_AUTO_SLEEP: '1', TC_NO_DOCK_ICON: '1', TC_NO_WAITING_NOTIFY: '1' } });
  bridge.stdout.on('data', (b) => { log += b; }); bridge.stderr.on('data', (b) => { log += b; });
  for (let i = 0; i < 400 && !log.includes('TermControl bridge on'); i++) { if (bridge.exitCode !== null) throw Error('bridge exited: ' + log.slice(-800)); await wait(25); }
  const setup = await fetch(origin + '/setup', { method: 'POST', redirect: 'manual', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email: 'fixture@example.test', password: 'hang-fixture-password', confirm: 'hang-fixture-password' }) });
  const cookie = setup.headers.get('set-cookie').split(';')[0];
  const get = (route, ms) => timed(fetch(origin + route, { headers: { cookie } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) })), ms);
  const post = (route, body, ms) => timed(fetch(origin + route, { method: 'POST', headers: { origin, cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) })), ms);
  const make = async (name, cwd) => (await post('/api/bots', { name, provider: 'codex', fallback: 'none', cwd }, 10000)).body.bot;
  const calm = await make('Calm', calmDir), book = await make('Book', bookDir);
  // The book bot keeps its pages in an extra folder on another drive, and its chat links to one of them.
  const botFile = path.join(cfg, 'bots', book.id, 'bot.json'), rec = JSON.parse(fs.readFileSync(botFile, 'utf8'));
  rec.extraRoots = [drive]; fs.writeFileSync(botFile, JSON.stringify(rec, null, 1));
  fs.appendFileSync(path.join(cfg, 'bots', book.id, 'chat.jsonl'), JSON.stringify({ id: 'pagelink0001', role: 'bot', at: Date.now(), text: `הנה העמוד: [העמוד הבא](<${path.join(drive, 'page.png')}>)` }) + '\n'); // the form his real chats use for folders with spaces
  step('ready', { calm: calm.id, book: book.id });

  // The drive stops answering.
  hang = spawn('python3', [path.join(HERE, 'hang-folder.py'), drive], { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  let hangErr = ''; hang.stderr.on('data', (b) => { hangErr += b; });
  const hung = await timed(new Promise((ok, no) => { hang.stdout.once('data', () => ok(true)); hang.once('exit', (c) => setImmediate(() => no(new Error(`hang helper exited ${c}: ${hangErr.trim().slice(-400)}`)))); }), 10000);
  step('drive-hangs', { hung });

  // He opens the book bot (its chat links into the hung folder) ...
  const bookFirst = get('/api/bot?id=' + book.id, 30000).then((r) => ({ ok: true, status: r.status }), (e) => ({ ok: false, error: e.message }));
  await wait(700);
  // ... then the other bot. It must open and answer as on any day.
  const t1 = Date.now();
  const calmOpen = await get('/api/bot?id=' + calm.id, 4000).then((r) => ({ ok: r.status === 200, ms: Date.now() - t1 }), (e) => ({ ok: false, error: e.message, ms: Date.now() - t1 }));
  step('other-bot-opens', calmOpen);
  const t2 = Date.now();
  const words = 'בדיקה ' + (Date.now() % 100000);
  const sent = await post('/api/bot/send', { id: calm.id, text: words }, 4000).then((r) => ({ ok: r.status === 200, status: r.status }), (e) => ({ ok: false, error: e.message }));
  let answered = false;
  for (let i = 0; i < 40 && !answered; i++) {
    const v = await get('/api/bot?id=' + calm.id, 3000).catch(() => null);
    answered = !!v?.body?.messages?.some((m) => m.role === 'bot' && String(m.text || '').includes('קיבלתי את ' + words));
    if (!answered) await wait(250);
  }
  step('other-bot-answers', { sent, answered, ms: Date.now() - t2, ...(answered ? {} : {
    rows: fs.readFileSync(path.join(cfg, 'bots', calm.id, 'chat.jsonl'), 'utf8').trim().split('\n').slice(-6).map((l) => l.slice(0, 220)),
    log: log.slice(-1200) }) });
  const listed = await get('/api/bots', 4000).then((r) => ({ ok: r.status === 200 }), (e) => ({ ok: false, error: e.message }));
  step('bot-list', listed);

  // The book bot's own chat: it opens too, and says plainly, in Hebrew, that its folder is not answering.
  const bookAgain = await get('/api/bot?id=' + book.id, 6000).then((r) => r, (e) => ({ status: 0, error: e.message }));
  const lines = (bookAgain.body?.messages || []).map((m) => String(m.text || ''));
  const notice = lines.find((t) => /לא עונה/.test(t) && t.includes('Book')) || null;
  step('affected-bot', { status: bookAgain.status, error: bookAgain.error || null, notice, firstOpen: await timed(bookFirst, 1000).catch(() => ({ ok: false, error: 'still waiting' })) });

  // He writes to the stuck bot itself: the bridge must stay answering (that bot may wait; nothing else does).
  const toBook = await post('/api/bot/send', { id: book.id, text: 'בדיקה לבוט התקוע' }, 4000).then((r) => ({ ok: r.status === 200 }), (e) => ({ ok: false, error: e.message }));
  await wait(2500);
  const t3 = Date.now();
  const stillAnswering = await get('/api/bot?id=' + calm.id, 4000).then((r) => ({ ok: r.status === 200, ms: Date.now() - t3 }), (e) => ({ ok: false, error: e.message }));
  step('write-to-stuck-bot', { toBook, stillAnswering });
} catch (error) {
  out.error = String(error?.stack || error).slice(0, 1500);
} finally {
  if (hang && hang.exitCode === null) { hang.kill('SIGTERM'); await Promise.race([new Promise((r) => hang.once('exit', r)), wait(5000)]); }
  if (bridge && bridge.exitCode === null) { bridge.kill('SIGKILL'); await Promise.race([new Promise((r) => bridge.once('exit', r)), wait(5000)]); }
  if (daemon) await new Promise((r) => daemon.close(r));
  fs.rmSync(root, { recursive: true, force: true });
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
}
