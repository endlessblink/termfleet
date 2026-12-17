// Noam 12 Dec 2026: "למה אי אפשר לפתוח טרמינל בתוך פרויקט ולעשות את זה?" and, on the design, "חשבתי שזה ממש יראה כמו
// שטרם UI נראה כרגע". The phone's new-agent launch offers a plain terminal (a real shell in the project folder) next to the
// agents; it needs no task, and it opens in the same terminal chat screen as every other terminal (plan Q.22).
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net'; import { spawn } from 'node:child_process';

test('a plain terminal can be opened in a project from the phone, with or without a first command', { timeout: 60000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-plain-terminal-')), data = path.join(root, 'data'), config = path.join(root, 'config'), bin = path.join(root, 'bin'), cwd = path.join(root, 'paper');
  for (const dir of [config, bin, cwd, path.join(data, 'terminal-workspace', 'child-requests')]) fs.mkdirSync(dir, { recursive: true });
  const workspaceFile = path.join(data, 'terminal-workspace', 'workspace.json'), cap = path.join(data, 'terminal-workspace', 'child-requests', '.project-launch'), log = path.join(root, 'launch.json');
  fs.writeFileSync(workspaceFile, JSON.stringify({ groups: [{ id: 'paper-id', name: 'Paper Bot', projectRoot: cwd }], tabs: [] }));
  fs.writeFileSync(cap, JSON.stringify({ version: 2, updatedAt: Date.now() }));
  const cli = path.join(bin, 'termfleet-child');
  fs.writeFileSync(cli, '#!/usr/bin/env node\n' + `const fs=require('node:fs'),a=process.argv.slice(2);fs.writeFileSync(${JSON.stringify(log)},JSON.stringify({args:a,task:fs.readFileSync(a[a.indexOf('--task-file')+1],'utf8')}));console.log(JSON.stringify({ok:true,childPaneId:'synthetic-shell-pane'}));`);
  fs.chmodSync(cli, 0o700);
  process.env.TC_CONFIG_DIR = config; const account = await import('../bridge/accounts.mjs'); account.createAccount('fixture@example.test', 'a-long-fixture-password');
  const allocator = net.createServer(); await new Promise((r) => allocator.listen(0, '127.0.0.1', r)); const port = allocator.address().port; await new Promise((r) => allocator.close(r));
  const bridge = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { cwd: path.resolve(import.meta.dirname, '../..'), env: { ...process.env, HOME: root, TC_CONFIG_DIR: config, TC_CLAUDE_PROJECTS_DIR: root, TERMFLEET_DAEMON_SOCKET: path.join(root, 'no-daemon.sock'), XDG_DATA_HOME: data, TC_HOST: '127.0.0.1', TC_PORT: String(port), PATH: bin + ':' + process.env.PATH }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 160; i++) { try { await fetch(`http://127.0.0.1:${port}/login`); break; } catch { await new Promise((r) => setTimeout(r, 25)); } }
    const base = `http://127.0.0.1:${port}`, login = await fetch(base + '/embed', { headers: { 'sec-fetch-dest': 'iframe' }, redirect: 'manual' }), cookie = login.headers.get('set-cookie').split(';')[0];
    const post = (body) => fetch(base + '/api/spawn', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
    const projects = await (await fetch(base + '/api/projects', { headers: { cookie } })).json();
    assert.ok(projects.providers.some((p) => p.id === 'shell'), 'the plain terminal is offered next to the agents');

    const empty = await post({ projectId: 'paper-id', provider: 'shell', task: '' });
    assert.equal(empty.status, 200, 'a plain terminal needs no task');
    let run = JSON.parse(fs.readFileSync(log, 'utf8'));
    assert.equal(run.args[run.args.indexOf('--provider') + 1], 'shell');
    assert.equal(run.args[run.args.indexOf('--cwd') + 1], cwd, 'it opens in the project folder');
    assert.match(run.task, /^if \[ -r '[^']+\/terminal-workspace\/shell\/termfleet\.bash' \]; then exec bash --rcfile '[^']+' -i; else clear; fi$/, 'with nothing typed it opens a reporting shell, nothing else runs');
    assert.ok(fs.existsSync(path.join(data, 'terminal-workspace', 'shell', 'termfleet.bash')), 'the startup file is installed for the terminal');

    fs.unlinkSync(log);
    assert.equal((await post({ projectId: 'paper-id', provider: 'shell', task: 'git status' })).status, 200);
    run = JSON.parse(fs.readFileSync(log, 'utf8'));
    assert.match(run.task, /TERMFLEET_SHELL_FIRST='git status' exec bash --rcfile /, 'a typed first command runs once inside the reporting shell');

    fs.unlinkSync(log);
    assert.equal((await post({ projectId: 'paper-id', provider: 'codex', task: '' })).status, 400, 'an agent still needs to be told what to do');
    assert.equal(fs.existsSync(log), false);
  } finally { bridge.kill(); await new Promise((r) => bridge.once('exit', r)); fs.rmSync(root, { recursive: true, force: true }); }
});

test('the open-new sheet offers טרמינל and starts it with nothing typed (Noam 12 Dec 2026; three rows per Q.53, 17 Dec)', { timeout: 90000 }, async () => {
  const { chromium } = await import('playwright'); const http = await import('node:http');
  const app = path.resolve(import.meta.dirname, '../app') + '/';
  const server = http.createServer((q, r) => { const p = new URL(q.url, 'http://f').pathname, f = path.resolve(app, p === '/' ? 'index.html' : p.replace(/^\/app\//, '').replace(/^\//, '')); if (!f.startsWith(app) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.setHeader('content-type', ({ '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml' })[path.extname(f)] || 'text/javascript'); r.end(fs.readFileSync(f)); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 412, height: 860 }, locale: 'he-IL', serviceWorkers: 'block' });
    await page.addInitScript(() => { localStorage.setItem('termcontrol-fleet-tab', 'terminals'); localStorage.setItem('termcontrol-language', 'he'); });
    const spawned = [];
    await page.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin !== base) return route.abort(); if (!u.pathname.startsWith('/api/')) return route.continue();
      if (u.pathname === '/api/projects') return route.fulfill({ json: { ready: true, capabilityVersion: 2, projects: [{ id: 'p1', name: 'paper', cwd: '/x/paper' }], providers: [{ id: 'claude', name: 'Claude' }, { id: 'codex', name: 'Codex' }, { id: 'shell', name: 'Terminal' }] } });
      if (u.pathname === '/api/spawn') { spawned.push(JSON.parse(route.request().postData() || '{}')); return route.fulfill({ json: { ok: true } }); }
      return route.fulfill({ json: { ok: true, bots: [], groups: [], panes: [], rooms: [], items: [], daemon: true } }); });
    await page.goto(base + '/'); await page.locator('.fleet-content.mobile-inbox').waitFor({ timeout: 20000 });
    await page.locator('.addagent,[data-managed-terminal-entry]').first().click();
    const form = page.locator('form.newagent'); await form.locator('.open-kind[data-kind="terminal"]').waitFor();
    await form.locator('select').selectOption('p1');
    const terminal = form.locator('.open-kind[data-kind="terminal"]');
    assert.match(await terminal.innerText(), /טרמינל/, 'the row reads טרמינל');
    await terminal.click();
    await page.waitForFunction(() => true);
    for (let n = 0; n < 50 && !spawned.length; n++) await page.waitForTimeout(100);
    assert.equal(spawned.length, 1, 'one tap starts the terminal, with nothing typed');
    assert.equal(spawned[0].provider, 'shell');
  } finally { await browser.close(); server.close(); }
});
