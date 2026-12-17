// Q.51 screenshots: the live bridge's real data (GET only; every other request is refused here, so nothing is sent to a
// terminal), drawn by THIS checkout's app files (/app/* and / are served from disk). 390x844, DPR 2.75, headless.
// node shoot.mjs <outDir> <name>=<hash or path> ...   e.g. trust=#terminal-xyz list=/
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, '../../../termcontrol/app');
const base = process.env.TC_URL || 'http://127.0.0.1:7810';
const [out, ...shots] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const type = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

const browser = await chromium.launch({ args: ['--mute-audio'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.DPR || 2.75), isMobile: true, hasTouch: true, serviceWorkers: 'block' });
await ctx.addInitScript(() => { try { localStorage.setItem('termcontrol-language', localStorage.getItem('termcontrol-language') || 'he'); } catch {} });
// Sign in the way the TermFleet desktop tab does (loopback iframe route), then keep the cookie.
const res = await fetch(`${base}/embed`, { headers: { 'sec-fetch-dest': 'iframe' }, redirect: 'manual' });
const cookie = /tc_session=[^;]+|[^=;\s]+=[^;]+/.exec(res.headers.get('set-cookie') || '')?.[0];
if (!cookie) throw Error(`no session from ${base}/embed (${res.status})`);
const [name, value] = cookie.split('=');
await ctx.addCookies([{ name, value, url: base }]);
await ctx.route('**/*', async (route) => {
  const req = route.request(), url = new URL(req.url());
  if (url.origin !== new URL(base).origin) return route.abort();
  // FAKE_SEND=1: a typed message is answered "accepted" here and never leaves this browser, to picture a just-sent message.
  if (process.env.FAKE_SEND && req.method() === 'POST' && url.pathname === '/api/send' && !/"askId"/.test(req.postData() || '')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, sentAt: Date.now(), delivered: true }) });
  if (req.method() !== 'GET' && req.method() !== 'HEAD') return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'preview: nothing is sent', notSent: true }) });
  // BEFORE=1 draws with the live release's own files, for the before picture.
  const file = process.env.BEFORE ? null : url.pathname === '/' ?path.join(app, 'index.html') : url.pathname.startsWith('/app/') ? path.join(app, url.pathname.slice(5)) : null;
  if (file && fs.existsSync(file)) return route.fulfill({ status: 200, contentType: type[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
  // The live bridge still runs the old card code: a start-screen card is worked out again here with THIS checkout's
  // asks.mjs from the same live screen, exactly as server.mjs /api/feed does (pendingAsk falls through to startupCard).
  if (!process.env.BEFORE && url.pathname === '/api/feed') {
    const live = await route.fetch();
    const data = await live.json();
    if (data?.ask?.startup && data.ask.screen) {
      const { startupCard } = await import(path.resolve(here, '../../../termcontrol/bridge/asks.mjs'));
      const card = startupCard(data.pane, data.ask.screen);
      if (card) data.ask = { ...card, screen: data.ask.screen, customAnswerSupported: false };
    }
    return route.fulfill({ response: live, body: JSON.stringify(data) });
  }
  return route.continue();
});
const page = await ctx.newPage();
for (const shot of shots) {
  const [label, where] = shot.split('=');
  await page.goto(`${base}/${where.startsWith('#') ? where : where.replace(/^\//, '')}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(Number(process.env.WAIT || 3500));
  if (process.env.STEP) await page.evaluate(process.env.STEP).catch(() => {});
  await page.waitForTimeout(600);
  const file = path.join(out, `${label}.png`);
  await page.screenshot({ path: file });
  if (process.env.BOXES) fs.writeFileSync(path.join(out, `${label}-boxes.json`), (await page.evaluate(`(${fs.readFileSync(process.env.BOXES, 'utf8').replace(/^\/\/.*$/gm, '')})()`)).join('\n'));
  console.log(file);
}
await browser.close();
