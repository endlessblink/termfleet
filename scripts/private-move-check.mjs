#!/usr/bin/env node
// D97 / S1.3: synthetic-fixture headless check of moving one bot's chat onto the record and back; no real chats, ledger,
// credentials or migration evidence. Nothing here touches the live bridge, the live bot or any terminal: own port, own
// folders, stand-in providers. Same list, same screen: send and answer, Stop, hard kill, undo.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { seedPrivateMoveFixture, PRIVATE_MOVE_PROVIDERS, PLAIN_BOT } from './lib/private-move-fixture.mjs';
import { enterPrivateHarness } from './lib/private-process-boundary.mjs';
import { copyTrackedSource } from './lib/private-source.mjs';

const boundaryRoot = enterPrivateHarness('tf-mc-');
if (!boundaryRoot) process.exit(process.exitCode ?? 1);

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const BOT = process.argv[2] || '92e6640f5c55'; // Exact synthetic identities only.
const tmp = boundaryRoot, log = (s) => console.log(s);
let b, browser, ok = false;
try {
  const source = copyTrackedSource(repo, path.join(tmp, 'source'));
  log('Private check runs from tracked source in the disposable directory.');
  log('Scope: synthetic-fixture; no actual migration or live delivery proof.');
  const load = (file) => import(pathToFileURL(path.join(source, file)).href);
  const { movedBotBridge, until, sleep } = await load('scripts/lib/moved-bot-bridge.mjs');
  const { chatStore, parseLines, onRecord } = await load('termcontrol/bridge/chat-store.mjs');
  const fixture = seedPrivateMoveFixture(tmp, BOT);
  b = await movedBotBridge({ root: tmp, id: BOT, claude: PRIVATE_MOVE_PROVIDERS[BOT] === 'claude' });
  await b.start();
  const launch = { headless: true, env: b.env, ...(process.env.TF_PRIVATE_CHROMIUM_EXECUTABLE ? { executablePath: process.env.TF_PRIVATE_CHROMIUM_EXECUTABLE } : {}) };
  browser = await chromium.launch(launch);
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
  await context.addCookies([{ name: 'tc_session', value: b.cookie.split('=').slice(1).join('='), url: b.base }]);
  const page = await context.newPage(), errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => location.protocol === 'http:' && localStorage.setItem('termcontrol-fleet-tab', 'bots'));
  await page.goto(b.base);
  await page.waitForSelector('.bots-home');
  const step = (name, cond, detail) => { if (!cond) throw new Error(`FAILED: ${name} ${detail ? JSON.stringify(detail).slice(0, 600) : ''}`); log(`ok   ${name}`); };
  const list = async () => (await b.http('GET', '/api/bots')).body.bots;
  const inList = async () => (await list()).find((x) => x.id === BOT);
  const cli = (...args) => { const r = spawnSync(process.execPath, ['scripts/chat-record.mjs', ...args], { cwd: source, env: { ...b.env }, encoding: 'utf8' }); return { status: r.status, out: r.stdout.trim(), err: r.stderr.trim(), json: (() => { try { return JSON.parse(r.stdout); } catch { return null; } })() }; };
  const rows = () => parseLines(chatStore(b.folder).text());
  const idle = () => until('idle', async () => (await b.view()).bot.state !== 'working', 40000);
  const answer = (mark) => until(`answer ${mark}`, async () => (await b.view()).messages.find((m) => m.role === 'bot' && m.text?.includes(mark)), 40000);
  const tree = () => fs.readdirSync(b.folder, { recursive: true }).map(String).filter((f) => !f.endsWith('.lock') && fs.existsSync(path.join(b.folder, f))).sort().filter((f) => fs.statSync(path.join(b.folder, f)).isFile()).map((f) => `${f}:${createHash('sha256').update(fs.readFileSync(path.join(b.folder, f))).digest('hex')}`).join('\n');
  // Everything the bot has except its chat: a move or an undo changes none of it, byte for byte.
  const settings = () => tree().split('\n').filter((f) => !/^(chat\.|chat-store|record\/)/.test(f)).join('\n');
  // The open page keeps its own read mark; it is closed, and nothing may have been written for 2 s, before files are compared.
  const quiet = async () => { await page.goto('about:blank'); for (let was = tree(), n = 0, since = Date.now(); Date.now() - since < 2000 && n < 60; n++) { await sleep(300); const now = tree(); if (now !== was) { was = now; since = Date.now(); } } };
  const differs =(one, two) => { const a = one.split('\n'), z = two.split('\n'); return [...a.filter((l) => !z.includes(l)), ...z.filter((l) => !a.includes(l))].map((l) => l.slice(0, 90)); };
  const row = () => page.locator(`.bot-row[data-bot="${BOT}"]`).first();
  // What the open chat shows, and where: the address and every drawn message.
  const open = async () => { await row().click(); await page.locator('.bot-feed [data-mid]').first().waitFor({ timeout: 20000 }); await page.waitForTimeout(1500); return drawn(); };
  const drawn = async () => ({ at: new URL(page.url()).pathname, rows: await page.locator('.bot-feed [data-mid]').evaluateAll((els) => els.map((e) => [e.dataset.mid, e.querySelector('.bubble,.msg-text')?.innerText || ''])) });
  const home = async (width) => { await page.setViewportSize({ width, height: width < 500 ? 800 : 940 }); await page.goto('about:blank'); await page.goto(b.base); await row().waitFor({ timeout: 20000 }); };
  const type = async (text) => { const box = page.locator('.composer textarea').last(); await box.waitFor({ timeout: 20000 }); await box.fill(text); await page.locator('.composer .send').last().click(); };
  const showsAnswer = (mark) => page.waitForFunction((m) => [...document.querySelectorAll('.bot-feed [data-mid]')].some((e) => e.innerText.includes(`Stand-in answer ${m}`)), mark, { timeout: 40000 });

  step('the bot is in the list before the move', Boolean(await inList()));
  const botsBefore = (await list()).map((x) => x.id).sort();
  const phoneBefore = await open(); await idle(); await quiet();
  const before = tree(), text = chatStore(b.folder).text();
  const refused = cli('on', BOT);
  step('without Noam\'s approval the move refuses and nothing changes', refused.status === 1 && /not approved/i.test(refused.err) && tree() === before && !onRecord(b.folder), refused);
  fs.writeFileSync(path.join(b.config, 'new-base-approved.json'), JSON.stringify({ approvedAt: new Date().toISOString(), screen: 'private-check', bots: [PLAIN_BOT] }));
  step('an approval for another bot does not move this one', cli('on', BOT).status === 1 && tree() === before);
  fs.writeFileSync(path.join(b.config, 'new-base-approved.json'), JSON.stringify({ approvedAt: new Date().toISOString(), screen: 'private-check', bots: '*' }));
  const was = settings(), on = cli('on', BOT);
  step('the move works on the synthetic fixture while the bridge runs', on.status === 0 && on.json.store === 'record' && onRecord(b.folder), on);
  step('every line is identical after the move and no setting changed', chatStore(b.folder).text() === text && settings() === was, { sameChat: chatStore(b.folder).text() === text, changed: differs(was, settings()), wasRows: text.length, isRows: chatStore(b.folder).text().slice(text.length, text.length + 400) });
  const moved = await inList();
  step('after the move the bot is STILL in the same list, as an ordinary row', moved && !moved.trial && JSON.stringify((await list()).map((x) => x.id).sort()) === JSON.stringify(botsBefore), moved);
  step('there is no second chat screen or second chat API', (await b.http('GET', '/app/trial/')).status === 404 && (await b.http('GET', '/api/trial-chat/view')).status === 404 && (await b.http('POST', '/api/trial-chat/switch', { action: 'on' })).status === 404);
  await home(390);
  step('the bot row shows on the phone', await page.locator(`.bot-row[data-bot="${BOT}"]`).count() === 1);
  const phoneAfter = await open();
  step('tapping it opens the same chat screen with the same messages', phoneAfter.at === '/' && phoneAfter.rows.length > 1 && JSON.stringify(phoneAfter) === JSON.stringify(phoneBefore), [phoneBefore, phoneAfter]);
  await type('private check message MARK-phone');
  await showsAnswer('MARK-phone').catch(async (e) => { console.error('screen text:', (await page.evaluate(() => document.body.innerText)).slice(-700)); throw e; });
  step('a sent message gets the (fake) answer on the same screen', rows().some((r) => r.role === 'bot' && r.text?.includes('MARK-phone')) && !fs.existsSync(path.join(b.folder, 'chat.jsonl')));
  await idle();
  // The wide desktop layout (the TermFleet window), also with another bot opened by hand first: never a lost bot, never another screen (Noam 1 Nov).
  await home(1800);
  await page.locator(`.bot-row[data-bot="${PLAIN_BOT}"]`).first().click();
  await page.waitForFunction((id) => location.hash === `#bot:${id}`, PLAIN_BOT, { timeout: 15000 });
  const wide = await open();
  const wideHash = await page.evaluate(() => location.hash);
  await home(390); const phone = await open();
  step('at desktop width the moved bot also opens the same screen', wide.at === '/' && wideHash === `#bot:${BOT}` && wide.rows.length > 2 && JSON.stringify(wide.rows.map(([id]) => id)) === JSON.stringify(phone.rows.map(([id]) => id)), [wide, wideHash, phone]);

  await type('HANG here'); await until('running', async () => b.launches().at(-1)?.said === 'HANG here');
  const stop = await b.http('POST', '/api/bot/stop', { id: BOT });
  await until('provider gone', () => spawnSync('pgrep', ['-f', path.join(tmp, 'bin', PRIVATE_MOVE_PROVIDERS[BOT])]).status === 1, 15000);
  await idle(); const started = b.launches().length; await sleep(2000);
  step('Stop ends the running turn and nothing starts by itself after it', stop.status === 200 && b.launches().length === started, stop);
  await type('carry on MARK-on'); await showsAnswer('MARK-on'); await idle();
  step('his next message after Stop is answered once', rows().filter((r) => r.role === 'bot' && r.text?.includes('MARK-on')).length === 1);

  await page.goto('about:blank');
  await b.stop('SIGKILL'); spawnSync('pkill', ['-9', '-f', 'core/writer.mjs']); await sleep(300);
  chatStore(b.folder).append({ id: 'outage-report', at: Date.now(), role: 'event', text: 'Report during the outage' });
  const saved = rows().filter((r) => r.id === 'outage-report').length === 1;
  await b.start(); await b.view();
  await until('writer took it', () => !fs.readdirSync(path.join(b.folder, 'record/inbox')).some((f) => f.endsWith('.json')));
  step('after a hard kill a report sent meanwhile is there exactly once', saved && rows().filter((r) => r.id === 'outage-report').length === 1 && (await b.view()).messages.filter((m) => m.id === 'outage-report').length === 1);
  await home(390); await open();
  await type('again MARK-again'); await showsAnswer('MARK-again'); await idle();
  step('the bot answers after the hard kill', true);

  await quiet(); const shown = JSON.stringify((await b.view()).messages), full = chatStore(b.folder).text();
  await quiet(); const own = settings(), off = cli('off', BOT);
  step('undo returns the old chat with everything said since', off.status === 0 && off.json.store === 'file' && fs.readFileSync(path.join(b.folder, 'chat.jsonl'), 'utf8') === full && full.startsWith(text) && JSON.stringify((await b.view()).messages) === shown && !fs.existsSync(path.join(b.folder, 'record')), off);
  const back = await inList();
  step('the bot is back as a normal bot and no setting changed', back && !back.trial && settings() === own, differs(own, settings()));
  await home(390); await open();
  await type('home MARK-home'); await showsAnswer('MARK-home');
  step('after undo the bot answers in the old chat', fs.readFileSync(path.join(b.folder, 'chat.jsonl'), 'utf8').includes('Stand-in answer MARK-home'));
  step('only this bot\'s provider was ever started', b.launches().every((l) => (l.args[0] === '-p') === (PRIVATE_MOVE_PROVIDERS[BOT] === 'claude')));
  step('the other bot\'s chat was not touched', fs.readFileSync(path.join(fixture.config, 'bots', PLAIN_BOT, 'chat.jsonl'), 'utf8').trim().split('\n').length === 2);
  step('no page errors', errors.length === 0, errors);
  ok = true;
} catch (e) {
  console.error(String(e.stack || e).slice(0, 1800)); console.error('bridge output:', b?.state.out.slice(-800));
  console.error('Private move check FAILED; nothing recorded; no live data was touched.');
} finally {
  await browser?.close();
  await b?.stop().catch(() => b.stop('SIGKILL').catch(() => {}));
  // The outer process owns removal after all namespaced children have exited.
}
if (!ok) process.exit(1);
const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
// private-check records the combined exact-head receipt after both move checks pass.
log(`Private move check passed on ${head.slice(0, 10)}.`);
process.exit(0);
