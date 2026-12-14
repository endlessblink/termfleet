#!/usr/bin/env node
// Private proof: the real bridge, today's engine and screen, on a COPY of health-coach's data moved onto the record.
// Stand-in provider, no network. It proves the mechanics; it is not a real model and not a real chat.
// Usage: node scripts/coach-store-proof.mjs <copy>   (<copy> holds bot/ ledger.jsonl owner-words.jsonl routines.json)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SANDBOX_HOME = '/tmp' + '/home'; // the empty home inside the sandbox
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), copy = fs.realpathSync(process.argv[2]);
if (!process.env.COACH_PROOF_INSIDE) {
  const node = fs.realpathSync(process.execPath);
  // An empty home (nothing of Noam's is readable there) with only the Node program put back.
  const runtime = path.dirname(path.dirname(node));
  const r = spawnSync('/usr/bin/bwrap', ['--die-with-parent', '--unshare-net', '--unshare-pid', '--ro-bind', '/', '/', '--tmpfs', '/tmp', '--tmpfs', '/run', '--tmpfs', os.userInfo().homedir, '--ro-bind', runtime, runtime, '--ro-bind', path.join(os.userInfo().homedir, '.cache/ms-playwright'), path.join(SANDBOX_HOME, '.cache/ms-playwright'), '--dev', '/dev', '--proc', '/proc',
    '--chdir', repo, '--clearenv', '--setenv', 'PATH', `${path.dirname(node)}:/usr/bin:/bin`, '--setenv', 'HOME', '/tmp/home', '--setenv', 'COACH_PROOF_INSIDE', '1', node, fileURLToPath(import.meta.url), copy], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
const { movedBotBridge, until, sleep } = await import('./lib/moved-bot-bridge.mjs');
const { updateBotState } = await import('../termcontrol/bridge/bot-stores.mjs');
const { chatStore, parseLines, onRecord } = await import('../termcontrol/bridge/chat-store.mjs');
const id = '92e6640f5c55', root = '/tmp/p'; fs.mkdirSync(root, { mode: 0o700 });
const step = (name, ok, detail) => { if (!ok) throw Error(`FAILED: ${name} ${detail === undefined ? '' : JSON.stringify(detail).slice(0, 900)}`); console.log(`ok   ${name}`); };
const b = await movedBotBridge({ root, id, automatic: true });
fs.cpSync(`${copy}/bot`, b.folder, { recursive: true });
fs.copyFileSync(`${copy}/ledger.jsonl`, `${b.req}/ledger.jsonl`); fs.copyFileSync(`${copy}/owner-words.jsonl`, `${b.config}/owner-words.jsonl`);
fs.writeFileSync(`${b.config}/bots/provider-state.json`, JSON.stringify({ version: 1, bots: { [id]: { provider: 'codex', active: 'codex', fallback: null, model: null, sessions: { codex: null, claude: { id: '11111111-1111-4111-8111-111111111111', started: false } } } } }));
const all = JSON.parse(fs.readFileSync(`${copy}/routines.json`, 'utf8')).routines.filter((r) => r.pane === `bot:${id}`);
// The first of its routines comes due shortly after the move; the other is untouched.
fs.writeFileSync(`${b.config}/routines.json`, JSON.stringify({ routines: all.map((r, i) => (i ? r : { ...r, text: 'routine MARK-routine', nextRunAt: Date.now() + 20_000 })) }));
// Only in the copy: where it works, and the two waiting rows, so that nothing old runs. The helpers and the pending event stay as they are.
updateBotState(b.folder, (bot) => { bot.cwd = b.home; delete bot.queued; return bot; });
const cli = (...args) => { const r = spawnSync(process.execPath, ['scripts/chat-record.mjs', ...args], { cwd: repo, env: { ...b.env, PATH: process.env.PATH }, encoding: 'utf8' }); return { status: r.status, out: r.stdout.trim(), err: r.stderr.trim(), json: (() => { try { return JSON.parse(r.stdout); } catch { return null; } })() }; };
const replyTo = async (mark) => until(`reply ${mark}`, async () => (await b.view()).messages.find((m) => m.role === 'bot' && m.text?.includes(mark)), 40000);
const idle = () => until('idle', async () => (await b.view()).bot.state !== 'working', 40000);
const rows = () => parseLines(chatStore(b.folder).text());
// Today's real screen, headless: what the open chat shows, as text, at both widths.
async function screen(open) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true }), shown = {};
  try {
    for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1400, height: 940 }]]) {
      const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
      await context.addCookies([{ name: 'tc_session', value: b.cookie.split('=').slice(1).join('='), url: b.base }]);
      const page = await context.newPage(), errors = []; page.on('pageerror', (e) => errors.push(String(e)));
      await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
      await page.goto(b.base); await page.locator(`.bot-row[data-bot="${id}"]`).first().waitFor({ timeout: 20000 });
      if (name === 'phone' || open) await page.locator(`.bot-row[data-bot="${id}"]`).first().click().catch(() => {});
      await page.locator('.bot-feed').waitFor({ timeout: 20000 }); await page.waitForTimeout(2500);
      shown[name] = { path: new URL(page.url()).pathname, rows: (await page.locator('.bot-feed [data-mid]').evaluateAll((els) => els.map((e) => e.dataset.mid))), text: (await page.locator('.bot-feed').innerText()).replace(/\s+/g, ' '), bots: await page.locator('.bot-row').count(), errors };
      await context.close();
    }
  } finally { await browser.close(); }
  return shown;
}
const record = () => fs.readFileSync(path.join(b.folder, 'record/config.json'), 'utf8') && chatStore(b.folder);
try {
  const original = fs.readFileSync(path.join(b.folder, 'chat.jsonl'), 'utf8');
  await b.start();
  const before = await b.view(), listBefore = (await b.http('GET', '/api/bots')).body.bots.length;
  step(`the coach's chat shows before the move (${before.messages.length} rows on screen)`, before.messages.length > 100);
  await b.send('hello MARK-before'); await replyTo('MARK-before'); await idle();
  const screenBefore = await screen(true), beforeMove = await b.view();
  const refused = cli('on', id); step('without approval the move refuses and changes nothing', refused.status === 1 && /not approved/.test(refused.err) && !onRecord(b.folder), refused);
  fs.writeFileSync(`${b.config}/new-base-approved.json`, JSON.stringify({ approvedAt: new Date().toISOString(), screen: 'private-proof', bots: [id] }));
  const t0 = Date.now(); const on = cli('on', id); step(`moved while the bridge runs (${Date.now() - t0} ms): ${on.out}`, on.status === 0 && on.json.store === 'record', on);
  step('every line is identical to the old chat', chatStore(b.folder).text() === fs.readFileSync(path.join(b.folder, 'chat.before-record.jsonl'), 'utf8') && chatStore(b.folder).text().startsWith(original));
  const after = await b.view();
  step('the same screen data before and after the move, row for row', JSON.stringify(after.messages) === JSON.stringify(beforeMove.messages));
  const screenAfter = await screen(true);
  for (const w of ['phone', 'desktop']) {
    const was = screenBefore[w], is = screenAfter[w], clock = (s) => s.replace(/\b\d+ ?(s|m|min|h|sec|seconds|minutes)\b( ago)?/g, 'T');
    step(`${w}: the drawn chat is the same page with the same ${is.rows.length} rows and words, no page errors`, is.path === '/' && was.path === '/' && is.rows.length > 10 && JSON.stringify(is.rows) === JSON.stringify(was.rows) && clock(is.text) === clock(was.text) && is.bots === was.bots && !is.errors.length, { was: [was.path, was.rows.length, was.bots, was.errors], is: [is.path, is.rows.length, is.bots, is.errors] });
  }
  step('same list, the coach is an ordinary row, no separate page', (await b.http('GET', '/api/bots')).body.bots.length === listBefore && !(await b.http('GET', '/api/bots')).body.bots.find((x) => x.id === id).trial && (await b.http('GET', '/api/trial-chat/view')).status === 404);

  let t = Date.now(); await b.send('hello MARK-after'); const reply = await replyTo('MARK-after');
  step(`a turn runs with today's engine and lands in the record (${Date.now() - t} ms)`, rows().some((r) => r.id === reply.id) && b.launches().at(-1).args.includes('workspace-write') || b.launches().at(-1).args.includes('resume'), b.launches().at(-1));
  step('its steps show and are in the record', rows().some((r) => r.role === 'activity' && r.at > t)); await idle();
  await until('settled', () => record().lines.openOwner().size === 0); step('his message is settled in the record', true);

  fs.mkdirSync(b.env.TC_UPLOAD_DIR, { recursive: true }); const picture = path.join(b.env.TC_UPLOAD_DIR, 'p.png'); fs.writeFileSync(picture, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aMZkAAAAASUVORK5CYII=', 'base64'));
  const pic = await b.send('look MARK-pic', { images: [picture] }); await replyTo('MARK-pic'); await idle();
  step('a picture reaches the model', pic.status === 200 && b.launches().at(-1).images.some((i) => i.includes('p.png')), b.launches().at(-1));

  await b.send('pineapple is his secret word MARK-word'); await replyTo('MARK-word'); await idle();
  await b.send('REMEMBER please'); const mem = await until('memory', async () => (await b.view()).messages.findLast((m) => m.role === 'bot' && /Found:/.test(m.text || '')), 40000);
  step('the bot\'s own memory command finds words said on the record', /pineapple/.test(mem.text) && !/FAILED/.test(mem.text), mem.text); await idle();

  await b.send('ASKME now'); const card = await until('question', async () => (await b.view()).messages.findLast((m) => m.role === 'bot' && m.question?.text?.includes('Which plan')), 40000); await idle();
  const tap = await b.send('Plan two MARK-tap', { answerTo: card.id }); await replyTo('MARK-tap');
  step('a question card shows and his tap answers it', tap.status === 200 && rows().some((r) => r.role === 'operator' && r.answerTo === card.id)); await idle();

  const r0 = rows().length;
  await until('routine', async () => rows().some((r) => r.role === 'bot' && r.text?.includes('MARK-routine')), 90000); await idle();
  step(`a routine of the moved bot fires by itself, lands in the record once and is answered (it has ${all.length})`, rows().filter((r) => r.role === 'operator' && r.text?.includes('MARK-routine')).length === 1);

  await b.send('HANG here'); await until('running', async () => (await b.view()).bot.state === 'working' || b.launches().at(-1).said.includes('HANG'));
  await b.send('after the hang MARK-queued');
  t = Date.now(); const stop = await b.http('POST', '/api/bot/stop', { id });
  await until('provider gone', () => spawnSync('pgrep', ['-f', path.join(root, 'bin/codex')]).status === 1, 15000);
  step(`Stop ends the running turn (${Date.now() - t} ms)`, stop.status === 200, stop); await idle();
  const n = b.launches().length; await sleep(2500); step('nothing starts by itself after Stop', b.launches().length === n);
  await b.send('carry on MARK-on'); await replyTo('MARK-on'); await idle(); step('his next message is answered', true);

  // A report sent while the bridge and the record's writer are both dead.
  await b.stop('SIGKILL'); spawnSync('pkill', ['-9', '-f', 'core/writer.mjs']); await sleep(300);
  const store = chatStore(b.folder), report = { id: 'outage-report', at: Date.now(), role: 'event', text: 'REPORT DURING OUTAGE' };
  store.append(report); const waiting = fs.readdirSync(path.join(b.folder, 'record/inbox')).length;
  step('a report during the outage is saved at once', waiting >= 1 && rows().filter((r) => r.id === report.id).length === 1);
  await b.start(); await b.view();
  await until('writer took it', () => !fs.readdirSync(path.join(b.folder, 'record/inbox')).some((f) => f.endsWith('.json')));
  step('after a hard kill it landed exactly once, and the chat shows it once', rows().filter((r) => r.id === report.id).length === 1 && (await b.view()).messages.filter((m) => m.id === report.id).length === 1);
  await b.send('again MARK-again'); await replyTo('MARK-again'); await idle(); step('the coach answers after the hard kill', true);
  step('no line was refused by the record', (store.lines.refresh(), store.lines.refused.length === 0), store.lines.refused);

  // The scorecard reads the moved bot.
  const day = new Date(Date.now() - 3600e3).toISOString().slice(0, 10);
  const score = () => JSON.parse(execFileSync('/usr/bin/python3', ['-I', 'scripts/real-use-scorecard.py', '--since', `${day}T00:00`, '--config', b.config, '--json', '--events-db', '/nonexistent.db'], { cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: '/tmp/home' } })).find((x) => x.bot === 'health-coach_dev');
  const onRecordScore = score(); step('the scorecard sees the moved coach', onRecordScore?.owner > 5 && onRecordScore.answers > 5, onRecordScore);

  const messages = (await b.view()).messages, said = rows().length;
  t = Date.now(); const off = cli('off', id); step(`undo while the bridge runs (${Date.now() - t} ms): ${off.out}`, off.status === 0 && off.json.store === 'file' && off.json.rows === said, off);
  step('after undo the screen shows the same rows, including everything said on the record', JSON.stringify((await b.view()).messages) === JSON.stringify(messages));
  step('the scorecard reads the same numbers from the old file', JSON.stringify(score()) === JSON.stringify(onRecordScore), [score(), onRecordScore]);
  await b.send('back home MARK-home'); await replyTo('MARK-home'); step('the coach answers from the old chat again', fs.readFileSync(path.join(b.folder, 'chat.jsonl'), 'utf8').includes('MARK-home'));
  console.log(`PROOF PASSED on ${r0} rows of copied data (stand-in provider; not a real chat)`);
} catch (error) { console.error(String(error.stack || error).slice(0, 1600)); console.error('bridge tail:', b.state.out.slice(-1200)); console.error('last launch:', JSON.stringify(b.launches().at(-1))?.slice(0, 500)); try { console.error('last rows:', JSON.stringify(rows().slice(-5)).slice(0, 1200)); } catch { /* none */ } process.exitCode = 1; }
finally { await b.stop('SIGKILL').catch(() => {}); setTimeout(() => process.exit(), 300); }
