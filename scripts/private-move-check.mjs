#!/usr/bin/env node
// D97 / S2.6a: synthetic-fixture headless move check; no real chats, ledger, credentials or migration evidence.
// Nothing here touches the live bridge, the live bot or any terminal: own port, own config folder, fake provider.
// Steps: switch on -> the coach row is in the list and opens the new screen -> send a message and get the fake answer -> switch off -> old chat is back.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import {seedPrivateMoveFixture,privateMoveEnvironment} from './lib/private-move-fixture.mjs';
import { enterPrivateHarness } from './lib/private-process-boundary.mjs';
import { buildPrivateChatSource } from './lib/private-chat-source.mjs';

const boundaryRoot = enterPrivateHarness('tf-mc-');
if (!boundaryRoot) process.exit(process.exitCode ?? 1);

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const COACH = '92e6640f5c55';
const BOT = process.argv[2] || COACH; // Exact synthetic identities only.
const isCoach = BOT === COACH;
const API = isCoach ? '/api/trial-chat' : `/api/trial-chat/b/${BOT}`;
// The imported runner uses Unix sockets, whose paths must fit within 107 bytes.
const tmpRoot = process.env.TF_PRIVATE_TMP || '/tmp';
fs.mkdirSync(tmpRoot, { recursive: true });
const tmp = boundaryRoot;
const log = (s) => console.log(s);
let child, browser, ok = false;
try {
  const source=await buildPrivateChatSource(repo,path.join(tmp,'source'));
  log('Private chat assets built from tracked source in the disposable directory.');
  const fixture=seedPrivateMoveFixture(tmp,BOT);
  const {config}=fixture;
  const approvalFile = path.join(config, 'new-base-approved.json');
  log('Scope: synthetic-fixture; no actual migration or live delivery proof.');
  const l = net.createServer(); await new Promise((r) => l.listen(0, '127.0.0.1', r)); const port = l.address().port; await new Promise((r) => l.close(r));
  const base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { cwd: source, stdio: ['ignore', 'pipe', 'pipe'], env:privateMoveEnvironment(tmp,fixture,BOT,port) });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 120; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  browser = await chromium.launch({ headless: true, env:privateMoveEnvironment(tmp,fixture,BOT,port), ...(process.env.TF_PRIVATE_CHROMIUM_EXECUTABLE?{executablePath:process.env.TF_PRIVATE_CHROMIUM_EXECUTABLE}:{}) });
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
  await page.goto(base);
  await page.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
  await page.waitForSelector('.bots-home');
  const call = (method, url, body) => page.evaluate(async ({ method, url, body }) => { const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, json: await r.json().catch(() => null) }; }, { method, url, body });
  const step = (name, cond, detail) => { if (!cond) throw new Error(`FAILED: ${name} ${detail ? JSON.stringify(detail).slice(0, 600) : ''}`); log(`ok   ${name}`); };

  step('the coach is in the list before the move', (await call('GET', '/api/bots')).json.bots.some((b) => b.id === BOT));
  // Fresh synthetic records have no historical helper or conversation leftovers.
  let ready = await call('GET', API + '/switch');
  log(`     readiness: ${JSON.stringify({ mode: ready.json.mode, canStart: ready.json.canStart, reasons: (ready.json.reasons || []).map((r) => r.slice(0, 90)) })}`);
  const botFile=path.join(config,'bots',BOT,'bot.json');
  const beforeRefusal=fs.readFileSync(botFile);
  const refused = await call('POST', API + '/switch', { action: 'on' });
  step('without Noam\'s approval the switch refuses and nothing changes', refused.status === 409 && /not approved/i.test(refused.json.error || '') && fs.readFileSync(botFile).equals(beforeRefusal) && !fs.existsSync(path.join(fixture.trial,'switch.json')), refused);
  fs.writeFileSync(approvalFile, JSON.stringify({ approvedAt: new Date().toISOString(), screen: 'private-check', bots: '*' }));
  const on = await call('POST', API + '/switch', { action: 'on' });
  step('switch on works on the synthetic fixture', on.status === 200 && on.json.enabled === true, on);
  const list = (await call('GET', '/api/bots')).json.bots;
  const row = list.find((b) => b.id === BOT);
  step('after the move the coach is STILL in the list and flagged for the new screen', row && row.trial === true, row);
  await page.reload(); await page.waitForSelector('.bots-home');
  step('the coach row shows on the phone', await page.locator(`[data-bot="${BOT}"]`).count() === 1);
  await page.locator(`[data-bot="${BOT}"]`).click();
  await page.waitForURL(/\/app\/trial\//, { timeout: 10000 });
  step('tapping it opens the new chat screen', true);
  const box = page.getByRole('textbox', { name: 'Message', exact: true });
  await box.waitFor({ timeout: 20000 });
  await page.waitForFunction(() => !document.querySelector('[role="textbox"], textarea')?.disabled, null, { timeout: 20000 });
  await box.fill('private check message');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  try { await page.waitForFunction(() => /Fake answer from the private check/.test(document.body.innerText), null, { timeout: 30000 }); }
  catch (e) { console.error('screen text:', (await page.evaluate(() => document.body.innerText)).slice(-700)); console.error('bridge output:', out.slice(-800)); throw e; }
  step('a sent message gets the (fake) answer on the new screen', true);
  // The wide desktop layout (the TermFleet window) must also land on the new screen, never on "That bot no longer exists" (Noam 1 Nov).
  await page.setViewportSize({ width: 1800, height: 940 });
  await page.goto(base); await page.waitForSelector(`[data-bot="${BOT}"]`, { timeout: 20000 });
  await page.locator(`[data-bot="${BOT}"]`).first().click();
  try { await page.waitForURL(/\/app\/trial\//, { timeout: 10000 }); }
  catch (e) { console.error('desktop page text:', (await page.evaluate(() => document.body.innerText)).slice(0, 400)); throw new Error('FAILED: at desktop width the moved bot does not open the new screen'); }
  step('at desktop width the moved bot also opens the new screen', true);
  const off = await call('POST', API + '/switch', { action: 'off' });
  step('switch off returns the old chat', off.status === 200 && off.json.enabled === false, off);
  const back = (await call('GET', '/api/bots')).json.bots.find((b) => b.id === BOT);
  step('the coach is back as a normal bot (no new-screen flag)', back && !back.trial, back);
  step('no page errors', errors.length === 0, errors);
  ok = true;
} catch (e) {
  console.error(String(e.message || e));
  console.error('Private move check FAILED; nothing recorded; no live data was touched.');
} finally {
  await browser?.close();
  if(child && child.exitCode===null){child.kill('SIGTERM');await new Promise(resolve=>{child.once('close',resolve);setTimeout(()=>{if(child.exitCode===null)child.kill('SIGKILL');resolve();},3000).unref();});}
  // The outer process owns removal after all namespaced children have exited.
}
if (!ok) process.exit(1);
const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
// private-check records the combined exact-head receipt after both move checks pass.
log(`Private move check passed on ${head.slice(0, 10)}.`);
