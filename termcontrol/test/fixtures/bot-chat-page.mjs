// One mocked bot chat for behaviour tests of the page: the real page and its real modules, with the
// bridge answered from memory. Nothing leaves the browser; every non-read request is recorded.
import fs from 'node:fs';
import { localAppModule } from './local-app-modules.mjs';

const html = fs.readFileSync(new URL('../../app/index.html', import.meta.url), 'utf8');
export const BOT_ID = 'aaaaaaaaaaaa';

// state: { messages, details, skills, skillsDelayMs } may be changed by the test while the page is open.
export async function openBotChat(browser, state = {}, { width = 1280, height = 900 } = {}) {
  const origin = 'http://botchat.synthetic';
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const posts = [], reads = [], errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const bot = { id: BOT_ID, name: 'Fixture bot', state: 'idle', provider: 'claude', helpers: [] };
  await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
  await page.route(origin + '/**', async (route) => {
    const appModule = localAppModule(route); if (appModule) return appModule;
    const request = route.request(), url = new URL(request.url());
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
    if (!url.pathname.startsWith('/api/')) return route.fulfill({ status: 404, body: '' });
    if (request.method() !== 'GET') {
      let body = null; try { body = request.postDataJSON(); } catch {}
      posts.push({ path: url.pathname, body });
      return route.fulfill({ json: { ok: true } });
    }
    reads.push(url.pathname);
    let data = { ok: true, bots: [bot], groups: [], panes: [], folders: [], skills: [], routines: [], asks: [], items: [] };
    if (url.pathname === '/api/bot') data = { bot: { ...bot, ...(state.bot || {}) }, messages: state.messages || [], requirements: [], asks: [], tryNow: [], details: state.details || {} };
    if (/skills/.test(url.pathname)) {
      if (state.skillsDelayMs) await new Promise((resolve) => setTimeout(resolve, state.skillsDelayMs));
      data = { skills: state.skills || [], pending: [] };
    }
    return route.fulfill({ json: data });
  });
  await page.goto(origin + '/#bot:' + BOT_ID);
  await page.locator('.bot-feed').waitFor();
  return { page, context, posts, reads, errors };
}
