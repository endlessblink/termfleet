// Phone notifications from agentd (design E, approved by Noam 9 Dec 2026). Only two moments notify: a bot waits for
// Noam, or a bot finished and answered. Nothing notifies while he has a bot's screen open. The push carries no
// content (so no payload encryption is needed): the phone's service worker wakes and fetches the newest notice with
// his sign-in cookie. Everything is async and bounded, so a slow push service never holds up an agent.
import { createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const b64url = buf => Buffer.from(buf).toString('base64url');
const KEEP_NOTICES = 20;
const SEEN_MS = 60_000;
// Real browser push services only, so a sign-up can never make agentd call an arbitrary address.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];

export function validEndpoint(value, allowLocal = false) {
  try {
    const url = new URL(value);
    if (url.username || url.password) return false;
    if (allowLocal && url.protocol === 'http:' && url.hostname === '127.0.0.1') return true;
    return url.protocol === 'https:' && PUSH_HOSTS.some(re => re.test(url.hostname));
  } catch { return false; }
}

export class Push {
  constructor({ configDir, stateDir, log = () => {}, now = () => Date.now(), fetchImpl = (...a) => fetch(...a), allowLocal = process.env.AGENTD_PUSH_ALLOW_LOCAL === '1' }) {
    Object.assign(this, { keyFile: join(configDir, 'push-keys.json'), file: join(stateDir, 'push.json'), log, now, fetch: fetchImpl, allowLocal });
    this.data = { subscriptions: [], notices: [] };
    this.lastSeen = new Map(); // agent id ('*' = any screen) -> when his open screen last said it is visible
    this.writing = Promise.resolve();
  }

  async open() {
    if (existsSync(this.keyFile)) this.vapid = JSON.parse(await readFile(this.keyFile, 'utf8'));
    else {
      const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      const jwk = publicKey.export({ format: 'jwk' });
      this.vapid = { privateKey: privateKey.export({ format: 'pem', type: 'pkcs8' }),
        publicKey: b64url(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')])) };
      await writeFile(this.keyFile, JSON.stringify(this.vapid), { mode: 0o600 });
    }
    this.signer = createPrivateKey(this.vapid.privateKey);
    if (existsSync(this.file)) { try { this.data = { subscriptions: [], notices: [], ...JSON.parse(await readFile(this.file, 'utf8')) }; } catch { /* start clean */ } }
  }

  save() {
    this.writing = this.writing.then(async () => {
      const tmp = `${this.file}.tmp`;
      await writeFile(tmp, JSON.stringify(this.data), { mode: 0o600 });
      await rename(tmp, this.file);
    }).catch(error => this.log('push-save-failed', { error: error.message }));
    return this.writing;
  }

  publicKey() { return this.vapid.publicKey; }
  /** When to notify, his choice: 'all' (waits and finished), 'waits' (only when a bot waits for him), 'none'. */
  level() { return this.data.level || 'all'; }
  async setLevel(level) {
    if (!['all', 'waits', 'none'].includes(level)) return { ok: false, error: 'unknown level' };
    this.data.level = level; await this.save(); return { ok: true, level };
  }
  count() { return this.data.subscriptions.length; }

  async subscribe(sub) {
    const endpoint = String(sub?.endpoint || '');
    if (!validEndpoint(endpoint, this.allowLocal)) return { ok: false, error: 'That is not a phone notification address.' };
    this.data.subscriptions = this.data.subscriptions.filter(s => s.endpoint !== endpoint);
    this.data.subscriptions.push({ endpoint, at: this.now() });
    await this.save();
    return { ok: true, count: this.count() };
  }

  seen(agent) { this.lastSeen.set(agent || '*', this.now()); }
  watching(agent) { return this.now() - (this.lastSeen.get(agent) || 0) < SEEN_MS; }

  latest() { return this.data.notices.at(-1) || null; }

  /** The token a push service asks for (RFC 8292). */
  token(endpoint) {
    const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
    const claims = b64url(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(this.now() / 1000) + 12 * 3600, sub: 'mailto:termfleet@localhost' }));
    const signature = sign('sha256', Buffer.from(`${header}.${claims}`), { key: this.signer, dsaEncoding: 'ieee-p1363' });
    return `${header}.${claims}.${b64url(signature)}`;
  }

  /** note: { agent, title, body, url }. Returns what happened, for the log and the tests. */
  async notify(note) {
    if (this.level() === 'none' || (this.level() === 'waits' && note.kind === 'finished')) return { sent: 0, reason: 'his choice' };
    if (this.watching(note.agent)) return { sent: 0, reason: 'screen open' };
    if (!this.count()) return { sent: 0, reason: 'no phone signed up' };
    const notice = { id: `${this.now()}-${Math.random().toString(36).slice(2, 8)}`, at: this.now(),
      agent: note.agent, title: String(note.title).slice(0, 80), body: String(note.body || '').slice(0, 240), url: note.url || '/' };
    this.data.notices = [...this.data.notices, notice].slice(-KEEP_NOTICES);
    await this.save();
    let sent = 0;
    const gone = [];
    await Promise.all(this.data.subscriptions.map(async sub => {
      try {
        const res = await this.fetch(sub.endpoint, { method: 'POST', signal: AbortSignal.timeout(10_000),
          headers: { TTL: '3600', Urgency: 'high', 'content-length': '0', authorization: `vapid t=${this.token(sub.endpoint)}, k=${this.vapid.publicKey}` } });
        if (res.status === 404 || res.status === 410) gone.push(sub.endpoint);
        else if (res.ok) sent += 1;
        else this.log('push-refused', { status: res.status });
      } catch (error) { this.log('push-failed', { error: error.message }); }
    }));
    if (gone.length) { this.data.subscriptions = this.data.subscriptions.filter(s => !gone.includes(s.endpoint)); await this.save(); }
    return { sent, notice };
  }
}

/** The phone's service worker: wake on a push, fetch the newest notice, show it; a tap opens that bot's chat. */
export const SERVICE_WORKER = `
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => e.waitUntil((async () => {
  let n = { title: 'TermFleet', body: 'יש עדכון מבוט', url: '/' };
  try { const r = await fetch('/api/notices/latest', { credentials: 'include', cache: 'no-store' }); if (r.ok) n = (await r.json()).notice || n; } catch {}
  await self.registration.showNotification(n.title, { body: n.body, tag: n.agent || 'agentd', renotify: true, dir: 'rtl', lang: 'he', data: { url: n.url } });
})()));
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil((async () => {
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) { if ('focus' in c) { await c.navigate(url).catch(() => {}); return c.focus(); } }
  return self.clients.openWindow(url);
})()); });
`;
