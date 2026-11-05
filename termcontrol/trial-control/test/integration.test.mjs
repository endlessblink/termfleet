import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { chromium } from '@playwright/test';
import { buildChat } from '../../trial-chat/build.mjs';

const root = mkdtempSync(join(tmpdir(), 'tc-s1-integration-'));
process.env.TC_CONFIG_DIR = join(root, 'auth');
const { createAccount, verify, mintSession } = await import('../../bridge/accounts.mjs');
const { Bots } = await import('../../bridge/bots.mjs');
const { Routines } = await import('../../bridge/routines.mjs');
const { createTrialIntegration } = await import('../integration.mjs');
const { trialSwitchCommand } = await import('../cli.mjs');
const { TRIAL_BOT_ID: id } = await import('../switch.mjs');
const { call } = await import('../../core/client.mjs');
createAccount('integration@example.test', 'fixture-only-password');
const cookie = `tc_session=${mintSession(verify('integration@example.test', 'fixture-only-password')).value}`;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) { for (let i = 0; i < 500; i++) { if (await check()) return; await wait(20); } throw Error('Private condition timed out'); }

async function fixture(t) {
  const directory = mkdtempSync(join(root, 'record-'));
  const bin = join(directory, 'bin'); mkdirSync(bin);
  const script = `#!/usr/bin/env node
(async()=>{let input='';for await(const part of process.stdin)input+=part;const p=JSON.parse(input);
const event=(kind,body={})=>console.log(JSON.stringify({type:'assistant',message:{content:[{type:'text',text:JSON.stringify({protocol:'tc-run/1',...p.identity,kind,...body})}]}}));
event('received');event('result',{decision:{reply:'Private trial reply.'}});})();`;
  for (const name of ['claude', 'codex']) writeFileSync(join(bin, name), script, { mode: 0o700 });
  const sources = ['owner', 'bot', 'agent'].map(role => ({ id: randomUUID(), conversation: '6d455ff0-24c6-4d30-a844-0f8fc349e922', run: randomUUID(), sender: role, role, token: randomUUID() }));
  writeFileSync(join(directory, 'config.json'), JSON.stringify({ sources }));
  writeFileSync(join(directory, 'runtime.json'), JSON.stringify({ version: 1, bot: id, cwd: directory, provider: 'claude', model: 'sonnet', env: { PATH: `${bin}:${process.env.PATH}`, TC_CLAUDE_BIN: join(bin, 'claude'), TC_CODEX_BIN: join(bin, 'codex') } }));
  const bots = new Bots({ dir: join(directory, 'old-bots'), bins: { claude: join(bin, 'claude'), codex: join(bin, 'codex') }, panesNow: async () => [] });
  bots.write({ id, generationId: randomUUID(), name: 'health-coach_dev', provider: 'claude', cwd: directory, watches: [{ path: directory, head: 'saved-head', paused: false }], sessions: {} }, { create: true });
  const otherId = 'aaaaaaaaaaaa'; bots.write({ id: otherId, generationId: randomUUID(), name: 'Other bot', provider: 'claude', sessions: {} }, { create: true });
  const routines = new Routines({ file: join(directory, 'routines.json') });
  routines.create({ pane: `bot:${id}`, text: 'Saved routine', days: [1, 2], time: '09:15' });
  const saved = { routines: structuredClone(routines.forPane(`bot:${id}`)), watches: structuredClone(bots.watches(id)), bot: structuredClone(bots.read(id)) };
  const assetsDirectory = join(directory, 'assets');
  await buildChat(assetsDirectory);
  const integration = createTrialIntegration({ directory, bots, routines, assetsDirectory });
  let restoreHost;
  const restoreSettings=integration.control.adapter.restoreSettings;
  integration.control.adapter.restoreSettings=snapshot=>{
    restoreHost=integration.control.adapter.inspectOld().settings.bot;
    return restoreSettings(snapshot);
  };
  const assertRestored=()=>{
    const restored=bots.read(id),expected={...saved.bot};
    assert.ok(restoreHost,'capture fresh authorized host state before settings restoration');
    for(const key of ['generationId','ownerAuthorityRevision','coordinationReportStopId','helperStop']){
      assert.deepEqual(restored[key],restoreHost[key],`retain exact current ${key}`);
      if(Object.hasOwn(restoreHost,key))expected[key]=restoreHost[key];else delete expected[key];
    }
    assert.deepEqual(restored,expected,'all saved configuration remains exact beside independently captured host fences');
    assert.equal(restored.ownerTaskReturn,undefined);assert.equal(restored.agentTask,undefined);assert.equal(restored.ownerAssignments,undefined);
  };
  const server = createServer(async (req, res) => { if (!await integration.handle(req, res, new URL(req.url, 'http://private'))) { res.writeHead(404); res.end(); } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, body, signedIn = true) => fetch(`${base}${route}`, { method: body ? 'POST' : 'GET', headers: { ...(signedIn ? { cookie } : {}), origin: base, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const command = action => trialSwitchCommand([action, base], { env: { TC_TRIAL_COOKIE: cookie } });
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await integration.close(); rmSync(directory, { recursive: true, force: true }); });
  return { directory, integration, bots, routines, saved, request, command, otherId, sources, base,assertRestored };
}

test('signed-in trial button shows helper refusal, starts, returns, repeats and survives reload', async t => {
  const f = await fixture(t);
  const helpersFile = join(f.bots.folder(id), 'helpers.json');
  writeFileSync(helpersFile, JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ name: `Private helper ${i + 1}`, paneId: `private-${i}` }))));
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addCookies([{ name: 'tc_session', value: cookie.slice('tc_session='.length), url: f.base }]);
  const page = await context.newPage();
  await page.goto(f.base + '/app/trial/');
  const control = page.getByRole('region', { name: 'Trial control' });
  await page.getByText(/9 helpers still open: Private helper 1/).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Start trial on this chat' }).isDisabled(), true);
  const refused = await f.request('/api/trial-chat/switch', { action: 'on' });
  assert.equal(refused.status, 409);
  assert.match((await refused.json()).error, /Private helper 9/);
  assert.equal(f.integration.control.read().mode, 'off');
  assert.equal(JSON.parse(readFileSync(helpersFile)).length, 9);
  // Explicit fixture cleanup only: no operator terminals exist in this test.
  writeFileSync(helpersFile, '[]');
  await until(() => page.getByRole('button', { name: 'Start trial on this chat' }).isEnabled());
  assert.match(await control.textContent(), /old chat is idle/);
  assert.equal((await f.request('/api/trial-chat/switch', { action: 'on' }, false)).status, 401);
  const archive = f.integration.control.adapter.archiveOld, stop = f.integration.control.adapter.stopNew;
  let releaseStart, releaseReturn;
  f.integration.control.adapter.archiveOld = async () => { await new Promise(resolve => { releaseStart = resolve; }); return archive(); };
  f.integration.control.adapter.stopNew = async () => { await new Promise(resolve => { releaseReturn = resolve; }); return stop(); };
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Start trial on this chat' }).click();
    await until(() => !!releaseStart);
    assert.equal(await control.getAttribute('data-state'), 'starting');
    assert.equal(await page.getByRole('button', { name: 'Starting…', exact: true }).isDisabled(), true);
    releaseStart(); releaseStart = null;
    await until(async () => (await control.getAttribute('data-state')) === 'on');
    assert.equal(f.integration.control.read().mode, 'on');
    await page.reload();
    await page.getByRole('button', { name: 'Back to the old chat' }).waitFor();
    await page.getByRole('button', { name: 'Back to the old chat' }).click();
    await until(() => !!releaseReturn);
    assert.equal(await control.getAttribute('data-state'), 'returning');
    releaseReturn(); releaseReturn = null;
    await until(async () => (await control.getAttribute('data-state')) === 'off');
    f.assertRestored();
    assert.notEqual(f.bots.read(id).generationId, f.saved.bot.generationId);
    assert.deepEqual(f.integration.control.read().settings.bot, f.bots.read(id));
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  f.integration.control.adapter.archiveOld = archive;
  f.integration.control.adapter.stopNew = stop;
  let writes = 0;
  await page.route('**/api/trial-chat/switch', async route => {
    if (route.request().method() === 'POST' && route.request().postDataJSON().action === 'on') {
      writes++; await route.fetch(); await route.abort();
    } else await route.continue();
  });
  await page.getByRole('button', { name: 'Start trial on this chat' }).click();
  await until(async () => (await control.getAttribute('data-state')) === 'refused');
  await page.getByRole('button', { name: 'Back to the old chat' }).waitFor();
  assert.equal(f.integration.control.read().mode, 'on');
  assert.equal(writes, 1); // Uncertain delivery reads status; it never repeats the write.
  await page.getByRole('button', { name: 'Back to the old chat' }).click();
  await until(async () => (await control.getAttribute('data-state')) === 'off');
  await context.clearCookies();
  await until(async () => (await control.textContent()).includes('Sign in again'));
  assert.equal(await page.getByRole('button', { name: 'Start trial on this chat' }).isDisabled(), true);
});

test('page reopening after an interrupted transfer offers return and never starts work automatically', async t => {
  const f = await fixture(t);
  // Durable phase left by a crash before archival, as in the controller SIGKILL test.
  f.integration.control.save({ ...f.integration.control.read(), settings: f.saved }, 'preparing');
  let starts = 0;
  const verify = f.integration.control.adapter.verifyNew;
  f.integration.control.adapter.verifyNew = () => { starts++; return verify(); };
  const browser = await chromium.launch({ headless: true }); t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1400, height: 940 } });
  await context.addCookies([{ name: 'tc_session', value: cookie.slice('tc_session='.length), url: f.base }]);
  const page = await context.newPage(); await page.goto(f.base + '/app/trial/');
  await page.getByText(/last change was not completed/).waitFor();
  await page.reload(); await page.getByText(/last change was not completed/).waitFor();
  assert.equal(starts, 0); assert.equal(f.integration.runtime.child, null);
  await page.getByRole('button', { name: 'Back to the old chat' }).click();
  await until(async () => (await page.locator('.trial-control').getAttribute('data-state')) === 'off');
  f.assertRestored();
  assert.deepEqual(f.integration.control.read().settings.bot, f.bots.read(id));
  assert.equal(starts, 0);
});

test('mounted trial is authenticated and default-off without starting private processes', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/api/trial-chat/switch', undefined, false)).status, 401);
  assert.equal((await f.request('/app/trial/', undefined, false)).status, 401);
  assert.equal((await f.request('/api/trial-chat/switch', { action: 'off' }, false)).status, 401);
  assert.equal((await fetch(f.base + '/api/trial-chat/switch', { method: 'POST', headers: { cookie, origin: 'https://elsewhere.invalid', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'on' }) })).status, 403);
  assert.equal((await f.command('status')).enabled, false);
  assert.equal(f.integration.runtime.child, null);
  assert.equal(existsSync(join(f.directory, 'core.sock')), false);
  assert.equal((await f.request('/api/trial-chat/message', { id: randomUUID(), text: 'Do not execute' })).status, 503);
  assert.ok(f.bots.read(id));
});

test('single command transfers exclusive ownership, replies via fake provider, restarts private core, and restores exact old settings', async t => {
  const f = await fixture(t);
  assert.equal((await f.command('on')).enabled, true);
  assert.equal(f.bots.read(id), null);
  assert.ok(f.bots.read(f.otherId));
  assert.match(f.bots.send(id, 'must refuse').error, /no longer exists/);
  assert.equal(f.bots.restore(id).ok, false);
  const response = await f.request('/api/trial-chat/message', { id: randomUUID(), text: 'Exact private words שלום', pictures: [] });
  assert.equal(response.status, 200);
  await until(async () => (await f.integration.runtime.runner.view()).entries.some(entry => entry.kind === 'bot-answer' && entry.payload.text === 'Private trial reply.'));
  const first = f.integration.runtime.child; first.kill('SIGTERM'); await once(first, 'exit');
  await until(async () => { try { return f.integration.runtime.child && f.integration.runtime.child !== first && (await f.integration.runtime.verify()).ok; } catch { return false; } });
  const page = await (await f.request('/api/trial-chat/view?limit=1')).json();
  assert.equal(page.source, 'record-core/1'); assert.equal(page.view.entries.length, 1); assert.equal(page.view.projection.version, 1);
  assert.equal((await f.command('off')).enabled, false);
  assert.ok(f.bots.read(id)); assert.ok(f.bots.read(f.otherId));
  assert.deepEqual(f.routines.forPane(`bot:${id}`), f.saved.routines);
  assert.deepEqual(f.bots.watches(id), f.saved.watches);
  f.assertRestored();
  assert.deepEqual(f.integration.control.read().settings.bot, f.bots.read(id));
  assert.equal(existsSync(join(f.directory, 'record.sqlite')), true);
  assert.equal(f.integration.runtime.child, null);
  assert.equal((await f.request('/api/trial-chat/message', { id: randomUUID(), text: 'Off stays off' })).status, 503);
  assert.equal((await f.command('on')).enabled, true);
  assert.equal((await f.command('off')).enabled, false);
});

test('old work and owned helpers refuse transfer without touching a terminal or starting a core', async t => {
  const f = await fixture(t);
  f.bots.queues.set(id, ['Pending owner words']);
  await assert.rejects(f.command('on'), /HTTP 409/); assert.equal(f.integration.runtime.child, null);
  f.bots.queues.delete(id);
  writeFileSync(join(f.bots.folder(id), 'helpers.json'), JSON.stringify([{ paneId: 'operator-pane', followed: false }]));
  await assert.rejects(f.command('on'), /HTTP 409/); assert.ok(f.bots.read(id)); assert.equal(f.integration.runtime.child, null);
});
