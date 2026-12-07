#!/usr/bin/env node
// `npm run usable`: one repeatable real-use run that answers one question with evidence:
// "can he use termfleet for his normal day today: yes or no, and what stops him".
//
// What it does (nothing here touches his live bridge, terminal service, desktop app or config):
//  1. Records his live processes, then re-runs itself inside a private network sandbox (no network at all:
//     no cloud AI, no live bridge, no Watchpost can be reached from inside).
//  2. Starts a private bridge from THIS checkout with a throwaway home, seeded with copies of the chats he
//     really used in the last two weeks, a stand-in AI engine and a stand-in terminal service.
//  3. Drives every chat journey (docs/usable/daily-journeys.md) through the real app in a headless browser at
//     phone size (412x915, touch) and computer size (1440x900), pressing the real controls.
//  4. Drives the desktop journeys on the installed release on a private virtual screen (scripts/usable/desktop.mjs).
//  5. Writes docs/usable/latest.md + docs/usable/latest/*.png and exits 1 when any CORE journey fails.
//
// Options: --only C03,C05   run some journeys only     --no-desktop   skip the desktop journeys
//          --out <dir>      write the result elsewhere (default docs/usable)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readScreen, judgeScreen } from './checks.mjs';
import { liveSnapshot, compareLive } from './live-guard.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const OUT = path.resolve(opt('--out', path.join(REPO, 'docs', 'usable')));

// ---------- 1. outside: record his live processes, enter the sandbox, compare afterwards ----------
if (process.env.USABLE_SANDBOX !== '1') {
  const before = liveSnapshot();
  console.log(`[usable] his live processes before: bridge ${before.bridge.join(',') || 'none'}, terminal service ${before.daemon.join(',') || 'none'}, desktop app ${before.app.join(',') || 'none'}`);
  const started = Date.now();
  // Inside the sandbox the account's home (what the bridge reads with os.userInfo(), not $HOME) is a private
  // folder mounted over /root, so nothing the private bridge writes "at home" can land in his real home.
  const privateRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'usable-root-'));
  const inner = spawnSync('unshare', ['-rnm', 'sh', '-c', 'ip link set lo up && mount --bind "$USABLE_PRIVATE_ROOT" /root && exec "$@"', 'sh', process.execPath, fileURLToPath(import.meta.url), ...args], {
    stdio: 'inherit', cwd: REPO, env: { ...process.env, USABLE_SANDBOX: '1', USABLE_REAL_HOME: os.userInfo().homedir, USABLE_REAL_UID: String(process.getuid()), USABLE_PRIVATE_ROOT: privateRoot },
  });
  fs.rmSync(privateRoot, { recursive: true, force: true });
  // Whatever happened inside, nothing of the run may stay behind (only the run's own processes qualify).
  const left = spawnSync(process.execPath, [path.join(HERE, 'stop-leftovers.mjs')], { encoding: 'utf8' }).stdout.trim();
  if (!left.startsWith('nothing')) console.log('[usable] cleaned up after the run: ' + left.split('\n')[0]);
  // Private copies of his chats never outlive the run, even after a crash.
  for (const d of fs.readdirSync(os.tmpdir())) {
    const full = path.join(os.tmpdir(), d);
    if (/^usable-(?!root-)/.test(d)) { try { if (fs.statSync(full).mtimeMs >= started - 1000 || fs.statSync(full).ctimeMs >= started - 1000) fs.rmSync(full, { recursive: true, force: true }); } catch {} }
  }
  if (inner.error || inner.status === null) { console.error('[usable] could not start the private sandbox:', inner.error?.message || inner.signal); process.exit(3); }
  const after = liveSnapshot();
  const verdict = compareLive(before, after);
  const resultFile = path.join(OUT, 'latest', 'result.json');
  try {
    const result = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
    result.live = { before, after, untouched: verdict.untouched, notes: verdict.notes };
    result.wallSeconds = Math.round((Date.now() - started) / 1000);
    fs.writeFileSync(resultFile, JSON.stringify(result, null, 1));
    const md = path.join(OUT, 'latest.md');
    fs.appendFileSync(md, `\n## His live processes\n\n${verdict.untouched ? 'Untouched' : '**CHANGED**'}: ${verdict.notes.join(' ')}\nWhole run took ${result.wallSeconds} seconds.\n`);
  } catch {}
  console.log(`[usable] his live processes after: ${verdict.untouched ? 'untouched' : 'CHANGED'} (${verdict.notes.join(' ')})`);
  process.exit(inner.status);
}

// ---------- 2. inside the sandbox ----------
const { startWorld } = await import('./world.mjs');
const { JOURNEYS } = await import('./journeys.mjs');
const { createRequire } = await import('node:module');
const require = createRequire(path.join(REPO, 'package.json'));
const { chromium, devices } = require('playwright');

const SHOTS = path.join(OUT, 'latest');
fs.mkdirSync(SHOTS, { recursive: true });
for (const f of fs.readdirSync(SHOTS)) if (f.endsWith('.png') || f === 'result.json') fs.rmSync(path.join(SHOTS, f));
const only = opt('--only', '').split(',').filter(Boolean);
const log = (...a) => console.log('[usable]', ...a);
const startedAt = new Date();
// The product code under test: the last commit that changed it (the run's own files do not count).
const commit = spawnSync('git', ['-C', REPO, 'log', '-1', '--format=%h', '--', 'termcontrol', 'src', 'src-tauri'], { encoding: 'utf8' }).stdout.trim();

// Disk watch (7 Dec: a drive hung with one write stuck and froze every bridge). Before and during the run the
// watched drive must keep finishing its work; if a request sits unfinished for 10 s the run stops at once.
const WATCH = process.env.USABLE_WATCH_DISK || 'nvme0n1';
const disk = { device: WATCH, stuck: null, worstIoPressure: 0 };
const readDisk = () => {
  try {
    const [r, w] = fs.readFileSync(`/sys/block/${WATCH}/inflight`, 'utf8').trim().split(/\s+/).map(Number);
    const st = fs.readFileSync(`/sys/block/${WATCH}/stat`, 'utf8').trim().split(/\s+/).map(Number);
    return { inflight: r + w, done: st[0] + st[4] };
  } catch { return null; }
};
let lastDisk = readDisk(), busySince = null;
const diskTimer = setInterval(() => {
  try { const m = fs.readFileSync('/proc/pressure/io', 'utf8').match(/full avg10=([\d.]+)/); if (m) disk.worstIoPressure = Math.max(disk.worstIoPressure, Number(m[1])); } catch {}
  const now = readDisk();
  if (!now || !lastDisk) return;
  if (now.inflight > 0 && now.done === lastDisk.done) busySince ??= Date.now(); else busySince = null;
  lastDisk = now;
  if (busySince && Date.now() - busySince >= 10000 && !disk.stuck) {
    disk.stuck = new Date().toISOString();
    log(`STOP: the ${WATCH} drive has had work stuck for 10 s; stopping the run now`);
    world?.stopBridge('SIGKILL').catch(() => {});
  }
}, 2000);
if (readDisk()?.inflight > 0) { await new Promise((r) => setTimeout(r, 12000)); }
if (disk.stuck) { log('the watched drive is stuck before the run started; nothing was run'); process.exit(4); }

let world = null;
// USABLE_KEEP_WORLD=1 keeps the private world (logs, chat copies) for diagnosis; it is deleted otherwise.
world = await startWorld({ stuckHelpers: 2, log, keep: process.env.USABLE_KEEP_WORLD === '1' });
const browser = await chromium.launch({ headless: true });
const common = { locale: 'he-IL', timezoneId: 'Asia/Jerusalem' };
let phoneCtx, deskCtx, phone, desk;
const pageErrors = [];
// Fresh phone and computer pages (again after a journey that left a page stuck).
async function newPages() {
  for (const c of [phoneCtx, deskCtx]) if (c) await c.close().catch(() => {});
  phoneCtx = await browser.newContext({ ...common, ...devices['Pixel 7'], viewport: { width: 412, height: 915 }, locale: 'he-IL' });
  deskCtx = await browser.newContext({ ...common, viewport: { width: 1440, height: 900 } });
  phone = await phoneCtx.newPage(); desk = await deskCtx.newPage();
  for (const p of [phone, desk]) { p.setDefaultTimeout(20000); p.setDefaultNavigationTimeout(30000); p.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 200))); }
}
await newPages();
const sizeOf = (p) => (p === phone ? 'phone' : 'computer');
// page.evaluate has no time limit of its own; a stuck page must not stop the whole run.
const timed = (promise, ms, what) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error(`${what} did not answer within ${ms / 1000} s`)), ms))]);

const his = new Set(world.bots.flatMap((b) => world.chatRows(b.id).filter((r) => r.role === 'operator').map((r) => String(r.text || '').slice(0, 200))));
const screenFailures = []; // universal failures, deduplicated over the whole run
const sentByHim = [];      // { bot, words, at } to check "no reply" at the end
const results = [];

async function login(p) {
  await p.goto(world.url + '/');
  await p.waitForTimeout(800);
  if (p.url().includes('/setup')) { await p.fill('#email', 'usable@example.test'); await p.fill('#password', 'usable-run-password'); await p.click('button[type=submit]'); await p.waitForTimeout(2500); }
  else if (p.url().includes('login')) { await p.fill('#password', 'usable-run-password'); await p.click('button[type=submit]'); await p.waitForTimeout(2500); }
}

function journeyApi(J) {
  const j = { id: J.id, expects: [], shots: [], universal: [], pressed: [], decisiveShot: null, cannotReason: null };
  const shotName = (p, label) => `${J.id}-${label}-${sizeOf(p)}.png`;
  j.shotNow = async (p, label) => { const f = shotName(p, label); await p.screenshot({ path: path.join(SHOTS, f), scale: 'css' }).catch(() => {}); j.shots.push(f); return label; };
  j.open = async (p, hash) => {
    await p.goto(world.url + hash);
    await p.waitForTimeout(600);
    if (/\/(setup|login)/.test(p.url())) { await login(p); await p.goto(world.url + hash); }
    await p.waitForTimeout(2200);
  };
  j.until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
  j.feedText = (p) => timed(p.evaluate(() => (document.querySelector('.bot-feed') || document.querySelector('main') || document.body).innerText), 15000, 'the page');
  j.feedHas = async (p, text) => (await j.feedText(p)).includes(text);
  j.feedMatches = async (p, re) => re.test(await j.feedText(p));
  j.busy = (p) => p.evaluate(() => { const b = document.querySelector('.busyline'); return !!(b && !b.classList.contains('idle') && b.innerText.trim()) || /עצירה/.test(document.querySelector('button.send')?.getAttribute('aria-label') || ''); });
  j.send = async (p, words, { enter = false } = {}) => {
    his.add(words);
    const bot = (p.url().match(/#bot:(\w+)/) || [])[1] || null;
    const box = p.locator('.composer textarea, textarea[aria-label="הודעה לבוט"]').first();
    await box.click().catch(() => {});
    await box.fill(words);
    const at = Date.now();
    if (enter) await box.press('Enter');
    else if (p === phone) await p.locator('button.send').first().tap();
    else await p.locator('button.send').first().click();
    sentByHim.push({ bot, words, at, journey: J.id });
    return at;
  };
  // A press must lead somewhere: a request that succeeds or a visible change, and never an error.
  j.press = async (p, locator, name) => {
    const linesNow = () => timed(p.evaluate(() => document.body.innerText.split('\n').map((l) => l.trim()).filter(Boolean)), 15000, 'the page').catch(() => []);
    const beforeLines = await linesNow();
    const before = beforeLines.join('\n');
    const answers = [];
    const onResponse = async (r) => { if (r.request().method() !== 'GET') { let body = ''; try { body = (await r.text()).slice(0, 300); } catch {} answers.push({ status: r.status(), body }); } };
    p.on('response', onResponse);
    let error = null;
    try { if (p === phone) await locator.tap({ timeout: 5000 }); else await locator.click({ timeout: 5000 }); } catch (e) { error = 'could not be pressed: ' + String(e.message).split('\n')[0]; }
    await p.waitForTimeout(2500);
    p.off('response', onResponse);
    const afterLines = await linesNow();
    const after = afterLines.join('\n');
    const bad = answers.find((a) => a.status >= 400);
    // Only lines that were not on the page before the press, and only words that mean "your press was refused".
    const had = new Set(beforeLines);
    const fresh = afterLines.filter((l) => !had.has(l));
    // S2.161 design C's waiting sentence about his held messages ("5 הודעות ישנות שלך לא נשלחו לבוט") says what waits; it is not a refused press.
    const errLine = fresh.find((l) => /was not sent|not sent|could not be (?:sent|verified)|no longer active|is unavailable|לא נשלח|לא נשלחה|לא ניתן לשלוח|התשובה לא/i.test(l) && !/הודעות ישנות שלך לא נשלחו לבוט|הודעה ישנה שלך לא נשלחה לבוט/.test(l)) || null;
    let problem = error || (bad ? `answered with an error: "${(bad.body.match(/"error":"([^"]+)"/) || [])[1] || bad.status}"` : null) || (errLine ? `answered with an error line: "${errLine.slice(0, 160)}"` : null);
    if (!problem && !answers.length && after === before) problem = 'did nothing (no request, no change on screen)';
    j.pressed.push({ name, ok: !problem, problem });
    if (problem) {
      const label = `press-${j.pressed.length}`;
      await j.shotNow(p, label);
      const f = { rule: 'button', text: `The button ${name} ${problem}.`, journey: J.id, shot: shotName(p, label) };
      j.universal.push(f);
      if (!screenFailures.some((x) => x.rule === f.rule && x.text === f.text)) screenFailures.push(f);
    }
    return !problem;
  };
  j.see = async (p, label, o = {}) => {
    const botName = o.bot ? world.bots.find((b) => b.id === o.bot)?.name : null;
    const running = () => (botName ? world.enginesRunning().filter((e) => e.bot === botName).length : null);
    const r1 = running();
    const screen = await timed(p.evaluate(readScreen, [...his]), 15000, 'the page');
    const r2 = running();
    let waitingForBot = null;
    if (o.bot) waitingForBot = await p.evaluate(async (id) => { try { const w = await (await fetch('/api/waiting')).json(); return w.items.filter((i) => i.go === `#bot:${id}`).length; } catch { return null; } }, o.bot);
    await j.shotNow(p, label);
    const fails = judgeScreen(screen, { hebrew: true, phoneChat: !!o.phoneChat && p === phone, running: r1 === r2 ? r1 : null, waitingForBot });
    for (const f of fails) {
      const item = { ...f, journey: J.id, shot: shotName(p, label) };
      j.universal.push(item);
      if (!screenFailures.some((x) => x.rule === f.rule && x.text === f.text)) screenFailures.push(item);
    }
    return screen;
  };
  j.expect = (okay, passText, failText) => { j.expects.push({ ok: !!okay, text: okay ? passText : failText }); return !!okay; };
  j.decisive = (label) => { j.decisiveShot = j.shots.find((s) => s.startsWith(`${J.id}-${label}-`)) || j.shots.at(-1) || null; };
  j.cannot = (reason) => { j.cannotReason = reason; };
  return j;
}

await login(phone).catch(() => {}); await login(desk).catch(() => {});
// Bad days (failures, lost network, bridge restart) go last, so they cannot spill into the ordinary journeys.
// Book-bot journeys go after the others (its stand-in folder is the one C21 makes hang), C21 last of all.
const ORDER = ['C01', 'C02', 'C03', 'C04', 'C07', 'C08', 'C13', 'C18', 'C10', 'C17', 'C05', 'C06', 'C09', 'C12', 'C14', 'C15', 'C16', 'C11', 'C19', 'C20', 'C21'];
const ordered = [...JOURNEYS].sort((a, b) => (ORDER.indexOf(a.id) + 1 || 99) - (ORDER.indexOf(b.id) + 1 || 99));
for (const J of ordered) {
  if (disk.stuck) { results.push({ id: J.id, title: J.title, core: J.core, size: J.size, verdict: 'could-not-run', cannot: 'The run stopped because a drive on this machine had work stuck.', expects: [], universal: [], pressed: [], shot: null, seconds: 0 }); continue; }
  if (only.length && !only.includes(J.id)) continue;
  // Let the previous journey's work finish first (up to 90 s), as he would wait before the next thing.
  for (let i = 0; i < 360 && world.enginesRunning().length; i++) await new Promise((r) => setTimeout(r, 250));
  const t0 = Date.now();
  log(`${J.id} ${J.title}`);
  const j = journeyApi(J);
  try { await timed(J.run(j, { world, phone, desk }), 6 * 60 * 1000, 'the journey'); }
  catch (e) {
    j.expects.push({ ok: false, text: `The journey could not finish (${String(e.message || e).split('\n')[0].slice(0, 160)}); counted as failed.` });
    await timed(j.shotNow(J.size === 'desk' ? desk : phone, 'broke'), 15000, 'picture').catch(() => {});
    j.decisive('broke');
    // Is the whole bridge frozen? Then that is what he meets: every screen stops answering.
    const alive = await fetch(world.url + '/login', { signal: AbortSignal.timeout(8000) }).then(() => true, () => false);
    if (!alive) {
      const f = { rule: 'frozen', text: `The whole app stopped answering during "${J.title}": every screen and every bot froze, until the bridge was restarted.`, journey: J.id, shot: j.shots.at(-1) || null };
      j.universal.push(f); screenFailures.push(f);
      log('  private bridge froze; restarting it to go on');
      await world.stopBridge('SIGKILL').catch(() => {});
      await world.startBridge().catch((e) => log('  restart failed: ' + e.message));
    }
    // A stuck page must not spill into the next journey.
    try { await newPages(); await login(phone); await login(desk); } catch (e) { log('  could not open fresh pages: ' + e.message); }
  }
  const ownFail = j.expects.filter((e) => !e.ok);
  const verdict = j.cannotReason ? 'could-not-run' : (ownFail.length || j.universal.length ? 'fail' : 'pass');
  results.push({ id: J.id, title: J.title, core: J.core, size: J.size, verdict, seconds: Math.round((Date.now() - t0) / 1000), expects: j.expects, universal: j.universal, pressed: j.pressed, shot: j.decisiveShot || j.shots.at(-1) || null, cannot: j.cannotReason });
  log(`  -> ${verdict}${ownFail.length ? ': ' + ownFail.map((e) => e.text).join(' | ') : ''}${j.universal.length ? ` (+${j.universal.length} screen failures)` : ''}`);
}

// "A message of his with no reply, no question and no visible failure after the allowed time."
const noReply = [];
for (const s of sentByHim) {
  if (!s.bot) continue;
  const rows = world.chatRows(s.bot);
  const i = rows.findIndex((r) => r.role === 'operator' && String(r.text || '').includes(s.words.slice(0, 20)));
  const later = i >= 0 ? rows.slice(i + 1) : [];
  const answered = later.some((r) => ['bot', 'error', 'needs-you', 'stuck'].includes(r.role) || r.question || /^terminal-ask/.test(r.role || ''));
  if (!answered) noReply.push(s);
}
for (const s of noReply) {
  const f = { rule: 'no-reply', text: `His message "${s.words.slice(0, 50)}" got no reply, no question and no failure line.`, journey: s.journey, shot: null };
  screenFailures.push(f);
  const r = results.find((x) => x.id === s.journey);
  if (r) { r.universal.push(f); if (r.verdict === 'pass') r.verdict = 'fail'; }
}

await browser.close();
const stopped = await world.stop();
log(`private chat world stopped; processes left: ${stopped.left.length}`);

// ---------- desktop journeys ----------
let desktop = [];
if (!disk.stuck && !flag('--no-desktop') && (!only.length || only.some((id) => id.startsWith('D')))) {
  const { runDesktop } = await import('./desktop.mjs');
  desktop = await runDesktop({ shots: SHOTS, only, log });
}
results.push(...desktop);
for (const r of desktop) for (const f of r.universal || []) screenFailures.push(f);

const { writeReport } = await import('./report.mjs');
const summary = writeReport({ out: OUT, results, screenFailures, startedAt, commit, bots: world.bots, pageErrors, disk });
clearInterval(diskTimer);
log(summary.topLine);
process.exit(disk.stuck ? 4 : summary.coreFailed ? 1 : 0);
