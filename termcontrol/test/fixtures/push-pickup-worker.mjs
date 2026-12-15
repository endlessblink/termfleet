import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { privateHomeMounted } from '../../../scripts/lib/private-process-boundary.mjs';

const [root, mode] = process.argv.slice(2);
const interruptedBeforeShow = ['before-show', 'uncertain-muted'].includes(mode);
assert.ok(root?.startsWith('/tmp/') && fs.realpathSync(root) === root);
assert.ok(privateHomeMounted(path.join(root, 'home')), 'browser and bridge require the private mounted home/network');
const config = path.join(root, 'config');
fs.mkdirSync(config, { recursive: true });
process.env.TC_CONFIG_DIR = config;
assert.ok(fs.realpathSync(process.env.TC_CONFIG_DIR).startsWith(root + path.sep));
const [{ Push }, { handlePushRoutes }, { currentUser }, accounts] = await Promise.all([
  import('../../bridge/push.mjs'), import('../../bridge/push-routes.mjs'), import('../../bridge/auth.mjs'), import('../../bridge/accounts.mjs'),
]);
const endpoints = ['https://push.invalid/private-x', 'https://push.invalid/private-y'];
const posts = [];
const push = new Push({ dir: config, fetchImpl: async (url, options) => {
  assert.ok(endpoints.includes(url), 'only the synthetic provider endpoint is accepted');
  assert.equal(options.method, 'POST'); posts.push(url); return { ok: true, status: 201 };
} });
assert.ok(push.file.startsWith(root + path.sep));
const sessions = [];
for (const name of ['x', 'y']) {
  assert.equal(accounts.createAccount(`${name}@private.test`, 'private-password').ok, true);
  sessions.push(accounts.mintSession(accounts.verify(`${name}@private.test`, 'private-password')).value);
}
const swPath = fileURLToPath(new URL('../../app/sw.js', import.meta.url));
const shown = [], present = new Map(), requested = [];
let loseReceipt = ['after-show', 'wrong-readback'].includes(mode);
// The notification that holds a notice (its own, or the summary it is a line of) and that notice's identity in it.
const holder = id => present.get(id) || [...present.values()].find(row => row.data.items?.some(item => item.noticeId === id));
const identityOf = id => present.get(id)?.data || holder(id)?.data.items.find(item => item.noticeId === id);
const json = (res, status, value) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(value)); };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://private.test');
    if (url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>Private notification proof</title>'); return; }
    if (url.pathname === '/sw.js') { res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }); res.end(fs.readFileSync(swPath)); return; }
    requested.push(url.pathname);
    if (url.pathname === '/_private/notifications') return json(res, 200, [...present.values()]);
    if (url.pathname === '/_private/show') {
      let body = ''; for await (const chunk of req) body += chunk;
      const { title, options } = JSON.parse(body);
      // Design ג: bot answers are lines in one summary notification. Each line new to it counts
      // as that notice being shown, in its own words.
      if (options.tag === 'termfleet-summary') {
        const before = new Set((present.get(options.tag)?.data.items || []).map(item => item.noticeId));
        for (const item of options.data.items) if (!before.has(item.noticeId)) shown.push({ id: item.noticeId, title: item.title, body: item.body, url: item.url });
      } else shown.push({ id: options.tag, title, body: options.body, url: options.data.url });
      present.set(options.tag, { tag: options.tag, data: options.data });
      return json(res, 200, { ok: true });
    }
    if (!currentUser(req)) return json(res, 401, { error: 'unauthorised' });
    if (url.pathname === '/app/notification-registration.mjs') {
      res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(fs.readFileSync(new URL('../../app/notification-registration.mjs', import.meta.url))); return;
    }
    if (mode === 'unsupported' && url.pathname === '/api/push/pending') return json(res, 404, { error: 'old server' });
    if (loseReceipt && url.pathname === '/api/push/receipt') { req.resume(); return json(res, 503, { error: 'private receipt interruption' }); }
    const handled = await handlePushRoutes(req, res, url, { push, json, currentUser,
      maintenanceAdmission: { assertCurrent() {} },
      readJson: async (request, max) => { let bytes = ''; for await (const chunk of request) { bytes += chunk; assert.ok(bytes.length <= max); } return JSON.parse(bytes || '{}'); },
    });
    if (!handled) json(res, 404, { error: 'unknown private route' });
  } catch (error) { json(res, 500, { error: error.message }); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const register = async index => {
  const response = await fetch(`${base}/api/push/subscribe`, { method: 'POST',
    headers: { cookie: `tc_session=${sessions[index]}`, 'content-type': 'application/json' },
    body: JSON.stringify({ subscription: { endpoint: endpoints[index] }, pickupVersion: 1 }),
  });
  assert.equal(response.status, 200); return response.json();
};
let browser;
try {
  await register(0);
  const a = push.prepare({ title: 'First private result', body: 'Result A', url: '/#bot:a', force: true }, { key: 'private-a' });
  if (mode === 'wrong-recipient') await register(1);
  const b = push.prepare({ title: 'Second private result', body: 'Result B', url: '/#bot:b', force: true }, { key: 'private-b' });
  for (const plan of mode === 'wrong-recipient' ? [b, a] : mode === 'two-notices' ? [a, b] : [a]) push.enqueueOnce(plan);
  if (mode === 'suppressed') push.policy = () => ({ suppress: 'notifications muted' });
  await push.dispatchPending();
  if (mode === 'paused') push.automatic = { paused: true };
  if (mode === 'muted') push.policy = () => ({ suppress: 'notifications muted' });
  const index = mode === 'wrong-recipient' ? 1 : 0;
  let context, page, cdp, sw, registration;
  async function openDevice() {
    context = await chromium.launchPersistentContext(path.join(root, 'browser-profile'), { headless: true, serviceWorkers: 'allow' });
    browser = context;
    if (mode !== 'signed-out') await context.addCookies([{ name: 'tc_session', value: sessions[index], url: base }]);
    page = await context.newPage(); cdp = await context.newCDPSession(page);
    const registrations = [];
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations: rows }) => registrations.push(...rows));
    await cdp.send('ServiceWorker.enable');
    const workerReady = context.serviceWorkers()[0] ? Promise.resolve(context.serviceWorkers()[0]) : context.waitForEvent('serviceworker');
    await page.goto(base);
    await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
    sw = await workerReady;
    registration = registrations.find(row => row.scopeURL === `${base}/` && !row.isDeleted);
    assert.ok(registration, 'the real worker registration was observed');
  }
  await openDevice();
  async function instrument(stall = false) { await sw.evaluate(({ endpoint, stall }) => {
    self.__showEntered = false; self.__pushCompleted = 0; self.__pushErrors = [];
    const waitUntil = ExtendableEvent.prototype.waitUntil;
    ExtendableEvent.prototype.waitUntil = function (work) {
      if (this.type === 'push') Promise.resolve(work).then(() => self.__pushCompleted++, error => {
        self.__pushErrors.push(String(error)); self.__pushCompleted++;
      });
      return waitUntil.call(this, work);
    };
    Object.defineProperty(self.registration.pushManager, 'getSubscription', { value: async () => ({ endpoint }) });
    Object.defineProperty(self.registration, 'showNotification', { value: async (title, options) => {
      self.__showEntered = true;
      if (stall) return new Promise(() => {});
      const response = await fetch('/_private/show', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title, options }) });
      if (!response.ok) throw Error('Private presentation boundary rejected the call.');
    } });
    Object.defineProperty(self.registration, 'getNotifications', { value: async ({ tag } = {}) => {
      const response = await fetch('/_private/notifications', { credentials: 'include' });
      if (!response.ok) throw Error('Private notification readback is unavailable.');
      return (await response.json()).filter(row => !tag || row.tag === tag);
    } });
  }, { endpoint: endpoints[index], stall }); }
  await instrument(interruptedBeforeShow);
  async function wake(expectedCompleted) {
    await cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: registration.registrationId, data: '' });
    for (let wait = 0; wait < 100; wait++) {
      if (await sw.evaluate(count => self.__pushCompleted >= count, expectedCompleted)) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(await sw.evaluate(() => self.__pushCompleted), expectedCompleted, 'the actual push waitUntil work settled');
    assert.deepEqual(await sw.evaluate(() => self.__pushErrors), []);
  }
  if (mode === 'registration') {
    const registered = await page.evaluate(async endpoint => {
      Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
      Object.defineProperty(PushManager.prototype, 'getSubscription', { value: async () => ({ endpoint }) });
      const { createNotificationRegistration } = await import('/app/notification-registration.mjs');
      let signedUp = 0;
      await createNotificationRegistration({ ui: english => english, onSignedUp: () => signedUp++ })({ quiet: true });
      return signedUp;
    }, endpoints[index]);
    assert.equal(registered, 1);
  }
  if (interruptedBeforeShow) {
    await cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: registration.registrationId, data: '' });
    for (let wait = 0; wait < 100 && !await sw.evaluate(() => self.__showEntered); wait++) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(await sw.evaluate(() => self.__showEntered), true, 'the worker received its durable claim before the simulated display interruption');
    assert.equal(shown.length, 0);
  } else await wake(1);
  if (mode === 'two-notices') await wake(2);
  if (['before-show', 'uncertain-muted', 'after-show', 'wrong-readback'].includes(mode)) {
    const first = push.read().queue[0].presentations[0];
    assert.equal(first.state, 'claimed', 'the interrupted or unacknowledged display remains uncertain');
    if (mode === 'wrong-readback') identityOf(a.id).planDigest = 'different-plan';
    if (mode === 'uncertain-muted') push.policy = () => ({ suppress: 'notifications muted after claim' });
    await context.close();
    loseReceipt = false;
    await openDevice(); await instrument(); await wake(1);
    const latest = push.read().queue[0].presentations[0];
    assert.equal(latest.claimId, first.claimId, 'worker restart cannot mint another presentation grant');
    assert.equal(latest.state, mode === 'after-show' ? 'acknowledged' : 'claimed');
    if (mode === 'after-show') assert.equal(latest.receipt.kind, 'observed-present');
    else assert.equal(push.pending(accounts.readSession(sessions[index]).id, { endpoint: endpoints[index] }).items[0].state, 'uncertain');
  }
  if (mode === 'click') {
    const clicked = await sw.evaluate(async data => {
      const calls = [];
      Object.defineProperty(self.clients, 'matchAll', { value: async () => [{ focus: async () => calls.push('focus'), navigate: async url => calls.push(url) }] });
      const event = new Event('notificationclick'); let work;
      Object.defineProperty(event, 'notification', { value: { data, close: () => calls.push('close') } });
      Object.defineProperty(event, 'waitUntil', { value: promise => { work = promise; } });
      self.dispatchEvent(event); await work; return calls;
    }, holder(a.id).data);
    assert.deepEqual(clicked, ['close', 'focus', a.url], 'the existing click handler keeps the saved notice destination');
  }
  assert.equal(requested.includes('/api/push/latest'), false, 'a new worker never downgrades to global-latest pickup');
  if (['paused', 'muted'].includes(mode)) {
    assert.deepEqual(shown, [], 'the worker must respect the typed hold, including generic fallback');
    assert.equal(push.read().queue[0].presentations?.length || 0, 0, 'a held notice keeps its unclaimed debt');
  }
  if (['uncertain-muted', 'suppressed'].includes(mode)) {
    assert.deepEqual(shown, [], 'known uncertain or suppressed debt never permits a fallback display');
    const saved = push.read().queue[0];
    assert.equal(mode === 'uncertain-muted' ? saved.presentations[0].state : saved.deliveries[0].state,
      mode === 'uncertain-muted' ? 'claimed' : 'suppressed');
  }
  const expected = mode === 'two-notices' ? [a.id, b.id] : mode === 'wrong-recipient' ? [b.id] : ['before-show', 'unsupported', 'signed-out', 'paused', 'muted', 'uncertain-muted', 'suppressed'].includes(mode) ? [] : [a.id];
  const notes = [a, b].map(({ id, title, body, url }) => ({ id, title, body, url }));
  assert.equal(posts.length, mode === 'suppressed' ? 0 : mode === 'wrong-recipient' ? 3 : mode === 'two-notices' ? 2 : 1, 'pickup never resends a provider POST');
  fs.writeFileSync(path.join(root, 'proof.json'), JSON.stringify({ shown: shown.filter(row => /^[a-f0-9]{64}$/.test(row.id)), notes, expected, providerCalls: posts.length }));
} finally {
  await browser?.close(); await new Promise(resolve => server.close(resolve));
}
