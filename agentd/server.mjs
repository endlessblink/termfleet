#!/usr/bin/env node
// agentd: the new base for TermFleet's agents (rebuild stage 1). One small service that never waits on one thing:
// every agent has its own record writer process and its own engine process, and every file or process step here is
// asynchronous, so a stuck drive or a stuck engine stays with that one agent. The phone and the desktop read the same API.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, createReadStream, watch } from 'node:fs';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { execFile } from 'node:child_process';
import { join, resolve } from 'node:path';
import { Agent } from './agent.mjs';
import { cardWriter } from './cards.mjs';
import { Push, SERVICE_WORKER } from './push.mjs';

const APP_PAGE = new URL('./app/index.html', import.meta.url);

const CONFIG_DIR = process.env.AGENTD_CONFIG_DIR || join(homedir(), '.config', 'termfleet-agentd');
const STATE_DIR = process.env.AGENTD_STATE_DIR || join(homedir(), '.local', 'share', 'termfleet-agentd');
const TOOLS_SERVER = new URL('./tools-mcp.mjs', import.meta.url).pathname;

const log = (event, data = {}) => process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), event, ...data })}\n`);

async function secret(file) {
  if (existsSync(file)) return (await readFile(file, 'utf8')).trim();
  const made = randomBytes(24).toString('hex');
  await writeFile(file, `${made}\n`, { mode: 0o600 });
  return made;
}

const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function startService({ configDir = CONFIG_DIR, stateDir = STATE_DIR, port, host, engineFactory = null, cardsDir } = {}) {
  await mkdir(configDir, { recursive: true, mode: 0o700 });
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const settings = existsSync(join(configDir, 'agents.json')) ? JSON.parse(await readFile(join(configDir, 'agents.json'), 'utf8')) : { agents: [] };
  const ownerToken = await secret(join(configDir, 'owner-token'));
  const toolToken = randomBytes(24).toString('hex'); // per run: only engines this service started can call tools
  const listen = { port: port ?? settings.port ?? 7340, host: host ?? settings.host ?? '127.0.0.1' };
  const agents = new Map();
  const failed = new Map();
  const listeners = new Set();
  const push = new Push({ configDir, stateDir, log });
  await push.open();
  const broadcast = (type, data) => { const line = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const res of listeners) res.write(line); };

  const server = createServer((req, res) => { route(req, res).catch(error => { log('request-failed', { url: req.url, error: error.message }); send(res, 500, { error: error.message }); }); });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(listen.port, listen.host, ok); });
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  // The desktop map reads this file; a failed agent shows there too, so Noam sees it was not forgotten.
  const cards = cardWriter({ dir: cardsDir, baseUrl: settings.publicUrl || baseUrl, log,
    list: () => [...[...agents.values()].map(a => a.summary()), ...[...failed.values()].map(f => ({ id: f.id, name: f.name, status: { kind: 'failed', line: 'הבוט לא עלה' } }))] });

  // Agents open independently: one that cannot start shows as failed and never holds up the others.
  const openAgent = async config => {
    const agent = new Agent({ config, stateDir: join(stateDir, 'agents', config.id), log, engineFactory,
      tools: { command: process.execPath, args: [TOOLS_SERVER], env: { AGENTD_URL: baseUrl, AGENTD_TOKEN: toolToken, AGENTD_AGENT: config.id } } });
    agent.on('changed', data => { broadcast('status', data); cards.touch(); });
    agent.on('phone', note => { push.notify(note).then(r => log('phone-notice', { agent: note.agent, sent: r.sent, reason: r.reason ?? null }), error => log('phone-notice-failed', { error: error.message })); });
    try { await agent.open(); agents.set(config.id, agent); }
    catch (error) { await agent.close(); failed.set(config.id, { id: config.id, name: config.name || config.id, error: error.message }); log('agent-open-failed', { agent: config.id, error: error.message }); }
  };
  await Promise.all(settings.agents.map(openAgent));
  cards.touch();

  // A bot added to agents.json starts on its own, while the bots already running keep working untouched.
  // (Changing or removing a running bot still takes a service restart, so no conversation is cut mid-turn.)
  let reloading = Promise.resolve();
  const reload = () => (reloading = reloading.then(async () => {
    let next;
    try { next = JSON.parse(await readFile(join(configDir, 'agents.json'), 'utf8')); } catch (error) { log('agents-reload-skipped', { error: error.message }); return []; }
    const added = (next.agents || []).filter(c => c?.id && /^[\w-]{1,40}$/.test(c.id) && !agents.has(c.id) && !failed.has(c.id));
    for (const config of added) { await openAgent(config); log('agent-added', { agent: config.id, ok: agents.has(config.id) }); }
    if (added.length) { cards.touch(); broadcast('agents', { added: added.map(c => c.id) }); }
    return added.map(c => c.id);
  }));
  let reloadTimer = null;
  const watcher = (() => { try { return watch(configDir, (_, name) => { if (name !== 'agents.json') return; clearTimeout(reloadTimer); reloadTimer = setTimeout(reload, 400); }); } catch { return null; } })();
  // Never frozen (R1-3): while systemd watches the service, it is told every few seconds that the service still
  // answers. If the service hangs, the signal stops and systemd restarts it; open messages resume from the record.
  const watchdogUsec = Number(process.env.WATCHDOG_USEC || 0);
  const watchdog = watchdogUsec && process.env.NOTIFY_SOCKET ? setInterval(() => {
    execFile('systemd-notify', [`--pid=${process.pid}`, 'WATCHDOG=1'], error => { if (error) log('watchdog-notify-failed', { error: error.message }); });
  }, Math.max(1000, watchdogUsec / 3000)) : null;
  watchdog?.unref();
  log('ready', { url: baseUrl, host: listen.host, agents: [...agents.keys()], failed: [...failed.keys()] });

  function send(res, status, body) {
    if (res.headersSent) return;
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  }

  async function body(req) {
    let data = '';
    for await (const part of req) { data += part; if (data.length > 256 * 1024) throw new Error('request too large'); }
    return data ? JSON.parse(data) : {};
  }

  function owner(req, url) {
    const header = req.headers.authorization?.replace(/^Bearer /, '');
    const cookie = /(?:^|;\s*)agentd=([^;]+)/.exec(req.headers.cookie || '')?.[1];
    return same(header, ownerToken) || same(cookie, ownerToken) || same(url.searchParams.get('token') ?? undefined, ownerToken);
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://local');
    const parts = url.pathname.split('/').filter(Boolean);

    if (req.method === 'POST' && url.pathname === '/internal/tool') {
      if (!same(req.headers.authorization?.replace(/^Bearer /, ''), toolToken)) return send(res, 403, { message: 'unauthorized' });
      const { agent: id, tool, input } = await body(req);
      const agent = agents.get(id);
      if (!agent) return send(res, 404, { message: 'unknown agent' });
      const result = await agent.tool(tool, input || {});
      if (result.ok) broadcast('chat', { agent: id });
      return send(res, result.ok ? 200 : 400, { message: result.message });
    }

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      // A link with ?token= signs this browser in once; the token then lives only in an HttpOnly cookie.
      const token = url.searchParams.get('token');
      if (token && same(token, ownerToken)) {
        res.writeHead(302, { location: '/', 'set-cookie': `agentd=${ownerToken}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` });
        return res.end();
      }
      const page = await readFile(APP_PAGE);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; img-src 'self' data:" });
      return res.end(page);
    }
    // Lets the phone add this screen to the home screen; iPhones send notifications only from there.
    if (req.method === 'GET' && url.pathname === '/manifest.webmanifest') {
      res.writeHead(200, { 'content-type': 'application/manifest+json; charset=utf-8' });
      return res.end(JSON.stringify({ name: 'TermFleet בוטים', short_name: 'בוטים', start_url: '/', scope: '/', display: 'standalone', dir: 'rtl', lang: 'he', background_color: '#141413', theme_color: '#141413' }));
    }
    if (req.method === 'GET' && url.pathname === '/sw.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache', 'service-worker-allowed': '/' });
      return res.end(SERVICE_WORKER);
    }
    if (url.pathname === '/api/health') return send(res, 200, { ok: true, agents: agents.size, failed: failed.size, at: new Date().toISOString() });
    if (!owner(req, url)) return send(res, 401, { error: 'sign in required' });

    // Phone notifications (design E).
    if (req.method === 'GET' && url.pathname === '/api/push/key') return send(res, 200, { key: push.publicKey(), count: push.count(), level: push.level() });
    if (req.method === 'POST' && url.pathname === '/api/push/subscribe') {
      const result = await push.subscribe(await body(req));
      return send(res, result.ok ? 200 : 400, result);
    }
    if (req.method === 'POST' && url.pathname === '/api/push/level') {
      const result = await push.setLevel(String((await body(req)).level || ''));
      return send(res, result.ok ? 200 : 400, result);
    }
    if (req.method === 'POST' && url.pathname === '/api/seen') { push.seen(String((await body(req)).agent || '')); return send(res, 200, { ok: true }); }
    if (req.method === 'GET' && url.pathname === '/api/notices/latest') return send(res, 200, { notice: push.latest() });

    if (req.method === 'GET' && url.pathname === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(`event: hello\ndata: ${JSON.stringify({ at: Date.now() })}\n\n`);
      listeners.add(res);
      const beat = setInterval(() => res.write(': beat\n\n'), 20_000);
      req.on('close', () => { clearInterval(beat); listeners.delete(res); });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/agents') {
      return send(res, 200, { agents: [...agents.values()].map(a => a.summary()), failed: [...failed.values()] });
    }
    if (parts[0] !== 'api' || parts[1] !== 'agents' || !parts[2]) return send(res, 404, { error: 'not found' });
    const agent = agents.get(parts[2]);
    if (!agent) return send(res, 404, { error: failed.get(parts[2])?.error || 'unknown agent' });
    const action = parts[3];

    if (req.method === 'GET' && action === 'chat') return send(res, 200, await agent.chat({ limit: Number(url.searchParams.get('limit') || 200) }));
    if (req.method === 'GET' && action === 'file') {
      const path = resolve(url.searchParams.get('path') || '');
      const chat = await agent.chat({ limit: 500 });
      // Only a file the agent itself showed in this chat.
      if (!chat.items.some(item => item.files?.some(f => f.path === path))) return send(res, 404, { error: 'not a file in this chat' });
      const info = await stat(path).catch(() => null);
      if (!info?.isFile()) return send(res, 404, { error: 'file is gone' });
      res.writeHead(200, { 'content-length': info.size, 'content-type': contentType(path), 'cache-control': 'private, max-age=3600' });
      return createReadStream(path).pipe(res);
    }
    if (req.method !== 'POST') return send(res, 404, { error: 'not found' });
    const input = await body(req);
    try {
      let result;
      if (action === 'messages') result = await agent.ownerMessage(input.text);
      else if (action === 'answers') result = await agent.answer(input.question, input.text);
      else if (action === 'stop') result = await agent.stop();
      else if (action === 'retry') result = await agent.retry(input.entry);
      else if (action === 'model') { result = await agent.setModel(input.model); if (!result.ok) return send(res, 400, { error: result.message }); }
      else return send(res, 404, { error: 'not found' });
      broadcast('chat', { agent: agent.id });
      return send(res, 200, result);
    } catch (error) { return send(res, 400, { error: error.message }); }
  }

  const close = async () => {
    watcher?.close(); clearTimeout(reloadTimer); await reloading;
    if (watchdog) clearInterval(watchdog);
    for (const res of listeners) res.end();
    await Promise.all([...agents.values()].map(agent => agent.close()));
    await cards.close();
    server.closeAllConnections?.();
    await new Promise(ok => server.close(ok));
  };
  return { server, url: baseUrl, ownerToken, agents, failed, reload, close };
}

function contentType(path) {
  const ext = path.split('.').pop().toLowerCase();
  return ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', html: 'text/html; charset=utf-8' })[ext] || 'application/octet-stream';
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const service = await startService();
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { service.close().finally(() => process.exit(0)); });
}
