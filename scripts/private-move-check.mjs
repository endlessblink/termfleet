#!/usr/bin/env node
// D97 / S2.6a: private end-to-end check of moving the coach bot to the new chat base, on a COPY of his real data.
// Nothing here touches the live bridge, the live bot or any terminal: own port, own config folder, fake provider.
// Steps: switch on -> the coach row is in the list and opens the new screen -> send a message and get the fake answer -> switch off -> old chat is back.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { markerDir } from './lib/private-check-gate.mjs';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const COACH = '92e6640f5c55';
const BOT = process.argv[2] || COACH;   // S2.6b: any bot id; the copy is of THAT bot's data
const isCoach = BOT === COACH;
const API = isCoach ? '/api/trial-chat' : `/api/trial-chat/b/${BOT}`;
const realConfig = path.join(os.homedir(), '.config/termcontrol');
const realTrial = !isCoach ? null : process.env.TC_TRIAL_DIR || fs.readFileSync(path.join(os.homedir(), '.config/termcontrol.env'), 'utf8').match(/^TC_TRIAL_DIR=(.+)$/m)?.[1];
const realReq = path.join(os.homedir(), '.local/share/termfleet/requirements');
const tmpRoot = process.env.TF_PRIVATE_TMP || '/media/endlessblink/data/.dev-tmp';
fs.mkdirSync(tmpRoot, { recursive: true });
const tmp = fs.mkdtempSync(path.join(tmpRoot, 'mc-'));
const log = (s) => console.log(s);
const cp = (from, to) => execFileSync('cp', ['-a', from, to]);
let child, browser, ok = false;
try {
  const config = path.join(tmp, 'config'), trial = path.join(tmp, 'trial'), req = path.join(tmp, 'req'), bin = path.join(tmp, 'bin'), home = path.join(tmp, 'home');
  for (const d of [config, path.join(config, 'bots'), req, bin, home]) fs.mkdirSync(d, { recursive: true });
  cp(path.join(realConfig, 'bots', BOT), path.join(config, 'bots', BOT));
  for (const f of ['owner-words.jsonl', 'owner-words.key']) cp(path.join(realConfig, f), path.join(config, f));
  cp(path.join(realReq, 'ledger.jsonl'), path.join(req, 'ledger.jsonl'));
  if (isCoach) cp(realTrial, trial); else fs.mkdirSync(trial, { recursive: true });
  // The live state of tonight's bot has leftovers unrelated to the move (a failed switch note, helpers whose terminals are gone).
  // In the COPY only, put those in the clean state the move needs, exactly as an operator would before starting.
  cp(path.join(realConfig, 'bots', 'provider-state.json'), path.join(config, 'bots', 'provider-state.json'));
  {
    const botFile = path.join(config, 'bots', BOT, 'bot.json');
    const b = JSON.parse(fs.readFileSync(botFile, 'utf8'));
    delete b.failedProviderSwitch; delete b.blocked; delete b.retry; delete b.inflight;
    // Also in the copy only: the real bot's open conversation (an unanswered message, a pending helper result, an open work order) must never decide whether the MOVE can be checked.
    delete b.helperEvents; delete b.helperEnrollments; delete b.queued; delete b.workOrder; delete b.ownerLast; delete b.pendingQuestions;
    fs.appendFileSync(path.join(config, 'bots', BOT, 'chat.jsonl'), JSON.stringify({ id: 'private-check-settle', at: Date.now(), role: 'bot', text: 'Settled for the private check.' }) + '\n');
    fs.writeFileSync(botFile, JSON.stringify(b, null, 1));
    const sp = path.join(config, 'bots', 'provider-state.json'); const st = JSON.parse(fs.readFileSync(sp, 'utf8'));
    if (st.bots?.[BOT]) { delete st.bots[BOT].providerSwitch; fs.writeFileSync(sp, JSON.stringify(st, null, 1)); }
    const { recordHelperClosure } = await import('./lib/helper-close-disposition.mjs');
    const { randomUUID } = await import('node:crypto');
    let list = []; try { list = JSON.parse(fs.readFileSync(path.join(config, 'bots', BOT, 'helpers.json'), 'utf8')); } catch { /* this bot has no helpers */ }
    for (const h of list.filter((x) => !x.followed && !x.ended)) recordHelperClosure(path.join(config, 'bots', BOT), h, { version: 1, paneId: h.paneId, daemonAbsent: true, closedAt: Date.now(), requestId: randomUUID() });
  }
  // The private bridge's own config gets the approval record the real one waits for (Noam's rule: nothing moves unapproved); the switch is first checked WITHOUT it.
  const approvalFile = path.join(config, 'new-base-approved.json');
  // a fake provider that speaks the runner protocol (tc-run/1) and never reaches a real plan
  fs.writeFileSync(path.join(bin, 'claude'), `#!/usr/bin/env node
(async()=>{let input='';for await(const part of process.stdin)input+=part;const p=JSON.parse(input);
const event=(kind,body={})=>console.log(JSON.stringify({type:'assistant',message:{content:[{type:'text',text:JSON.stringify({protocol:'tc-run/1',...p.identity,kind,...body})}]}}));
event('received');event('result',{decision:{reply:'Fake answer from the private check.'}});})();`, { mode: 0o700 });
  fs.copyFileSync(path.join(bin, 'claude'), path.join(bin, 'codex'));
  const l = net.createServer(); await new Promise((r) => l.listen(0, '127.0.0.1', r)); const port = l.address().port; await new Promise((r) => l.close(r));
  const base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env,
    TC_PORT: String(port), TC_HOST: '127.0.0.1', TC_CONFIG_DIR: config, TC_TRIAL_DIR: trial, ...(isCoach ? {} : { TC_NEW_BASE_BOTS: BOT }), TERMFLEET_REQ_DIR: req, TC_BOTS_HOME: home, TC_NO_AGENT_STATUS: '1',
    TC_CLAUDE_BIN: path.join(bin, 'claude'), TC_CODEX_BIN: path.join(bin, 'codex'), PATH: `${bin}:${process.env.PATH}`, TC_PROVIDER_STATE_FILE: path.join(config, 'bots', 'provider-state.json') } });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 120; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
  await page.goto(base);
  await page.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
  await page.waitForSelector('.bots-home');
  const call = (method, url, body) => page.evaluate(async ({ method, url, body }) => { const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, json: await r.json().catch(() => null) }; }, { method, url, body });
  const step = (name, cond, detail) => { if (!cond) throw new Error(`FAILED: ${name} ${detail ? JSON.stringify(detail).slice(0, 600) : ''}`); log(`ok   ${name}`); };

  step('the coach is in the list before the move', (await call('GET', '/api/bots')).json.bots.some((b) => b.id === BOT));
  // The real move loop retries every minute; give the private bridge's own background pass up to 90 seconds to settle leftovers.
  let ready = await call('GET', API + '/switch');
  for (let i = 0; i < 18 && !ready.json.canStart && !ready.json.enabled; i++) { await new Promise((r) => setTimeout(r, 5000)); ready = await call('GET', API + '/switch'); }
  log(`     readiness: ${JSON.stringify({ mode: ready.json.mode, canStart: ready.json.canStart, reasons: (ready.json.reasons || []).map((r) => r.slice(0, 90)) })}`);
  const refused = await call('POST', API + '/switch', { action: 'on' });
  step('without Noam\'s approval the switch refuses and nothing changes', refused.status === 409 && /not approved/i.test(refused.json.error || ''), refused);
  fs.writeFileSync(approvalFile, JSON.stringify({ approvedAt: new Date().toISOString(), screen: 'private-check', bots: '*' }));
  const on = await call('POST', API + '/switch', { action: 'on' });
  step('switch on works on the copy', on.status === 200 && on.json.enabled === true, on);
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
  await browser?.close(); child?.kill('SIGTERM');
  fs.rmSync(tmp, { recursive: true, force: true });
}
if (!ok) process.exit(1);
const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
fs.mkdirSync(markerDir(), { recursive: true });
fs.writeFileSync(path.join(markerDir(), (isCoach ? `${head}.move.json` : `${head}.move-${BOT}.json`)), JSON.stringify({ head, at: new Date().toISOString(), check: 'private-move-check', bot: BOT }));
log(`Private move check passed on ${head.slice(0, 10)}.`);
