// Read-only installed baseline via the existing loopback iframe sign-in flow.
// No credential files, real browser profile, private chat, POST, or provider calls.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = 'http://127.0.0.1:7810';
const output = process.argv[2] || '/tmp/termfleet-e2e-installed-baseline';
const visual = process.argv[3] === '--visual';
const readonlyRoutes = ['/', '/embed', '/api/bots', ...(visual ? ['/api/panes', '/api/rooms', '/api/waiting', '/api/app-version', '/api/session-events'] : [])];
const host = http.createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<html><body style="margin:0"><iframe title="Installed control" style="border:0;width:100vw;height:100vh" src="${base}/embed"></iframe></body></html>`);
});
await new Promise(resolve => host.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, serviceWorkers: 'block' });
  const blocked = new Map();
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    const permitted = request.method() === 'GET' && (
      url.origin === `http://127.0.0.1:${host.address().port}`
      || url.origin === base && (readonlyRoutes.includes(url.pathname) || url.pathname.startsWith('/app/')));
    if (permitted) return route.continue();
    const key = request.method() + ' ' + url.pathname;
    blocked.set(key, (blocked.get(key) || 0) + 1);
    return route.abort();
  });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${host.address().port}`, { waitUntil: 'domcontentloaded' });
  const frame = page.frames().find(frame => frame.parentFrame());
  assert.ok(frame, 'actual installed iframe exists');
  await frame.waitForURL(base + '/', { waitUntil: 'domcontentloaded' });
  if (visual) await frame.waitForFunction(() => !document.body.innerText.includes('Reconnecting...'), null, { timeout: 15000 });
  const botsResponse = await context.request.get(base + '/api/bots');
  assert.equal(botsResponse.status(), 200, 'existing local sign-in establishes authorized metadata access');
  const botList = await botsResponse.json();
  const response = await context.request.get(base + '/api/action-evidence?bot_id=315a7bfa1cef');
  assert.equal(response.status(), 200);
  const evidence = await response.json();
  const htmlResponse = await context.request.get(base + '/');
  assert.equal(htmlResponse.status(), 200);
  const html = await htmlResponse.body();
  await page.screenshot({ path: output + '.png' });
  const result = { observed_at: new Date().toISOString(), coverage: visual ? 'installed read-only root UI, not conversation/workflow acceptance' : 'read-only baseline, not repair acceptance',
    authentication: 'existing loopback iframe flow; no credential files or private browser profile',
    runtime: evidence.runtime, bot_count: Array.isArray(botList) ? botList.length : botList.bots?.length,
    bot_activity: (Array.isArray(botList) ? botList : botList.bots || []).map(bot => ({ id: bot.id, state: bot.state, queued: bot.queued })),
    html_sha256: crypto.createHash('sha256').update(html).digest('hex'),
    blocked_requests: Object.fromEntries(blocked), screenshot: output + '.png' };
  fs.writeFileSync(output + '.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ observed_at: result.observed_at, pid: result.runtime?.pid,
    source_sha256: result.runtime?.source_sha256, paused: result.runtime?.automatic_actions?.paused,
    retained: result.runtime?.automatic_actions?.retained?.length, bot_count: result.bot_count,
    proof: output + '.json' }));
} finally {
  await browser?.close();
  await new Promise(resolve => host.close(resolve));
}
