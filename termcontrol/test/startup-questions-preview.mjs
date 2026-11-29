// Isolated component evidence, not integrated app or live delivery evidence.
// node termcontrol/test/startup-questions-preview.mjs [approved-design-directory]
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const approved = process.argv[2] || path.resolve(repo, '../../docs/design/parallel-agents-2026-11-29');
const output = path.join(repo, 'docs/design/startup-questions-build');
fs.mkdirSync(output, { recursive: true });
const fonts = path.join(repo, 'node_modules/@fontsource/rubik/files');
const faces = ['hebrew', 'latin'].flatMap(script => [300, 400, 500].map(weight => {
  const name = `rubik-${script}-${weight}-normal.woff2`;
  if (!fs.existsSync(path.join(fonts, name))) throw Error(`Required local font missing: ${name}`);
  const range = script === 'hebrew' ? 'U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F' : 'U+0000-00FF,U+2000-206F,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF,U+FEFF,U+FFFD';
  return `@font-face{font-family:Rubik;font-style:normal;font-weight:${weight};src:url('/fonts/${name}') format('woff2');unicode-range:${range}}`;
})).join('\n');
const sources = Object.fromEntries(['card-a', 'setting-b'].map(name => [name, fs.readFileSync(path.join(approved, `${name}.html`), 'utf8')]));
const routes = new Map();
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://local');
  if (/^\/fonts\/rubik-(hebrew|latin)-(300|400|500)-normal\.woff2$/.test(url.pathname)) {
    res.setHeader('content-type', 'font/woff2'); return res.end(fs.readFileSync(path.join(fonts, path.basename(url.pathname))));
  }
  const appFile = { '/component.mjs': 'startup-questions.mjs', '/component.css': 'startup-questions.css' }[url.pathname];
  if (appFile) { res.setHeader('content-type', appFile.endsWith('.css') ? 'text/css' : 'text/javascript'); return res.end(fs.readFileSync(path.join(repo, 'termcontrol/app', appFile))); }
  if (!routes.has(url.pathname)) { res.writeHead(404); return res.end(); }
  res.setHeader('content-type', 'text/html'); res.end(routes.get(url.pathname));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
const hashes = [];
const record = file => hashes.push({ file: path.basename(file), sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex') });
try {
  const page = await browser.newPage();
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const pieces = await page.evaluate(sources => Object.fromEntries(Object.entries(sources).map(([name, source]) => {
    const doc = new DOMParser().parseFromString(source, 'text/html');
    return [name, { css: doc.querySelector('style').textContent,
      body: name === 'card-a' ? [...doc.querySelectorAll('.ask')].map(node => node.outerHTML).join('<div style="height:16px"></div>') : doc.querySelector('.both').outerHTML }];
  })), sources);
  const html = (css, content, script = '') => `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${faces}\n${css}</style><body><main class="screen">${content}</main>${script}</body></html>`;
  routes.set('/card-approved', html(pieces['card-a'].css, pieces['card-a'].body));
  routes.set('/setting-approved', html(pieces['setting-b'].css, pieces['setting-b'].body));
  const componentScript = `<script type="module">import {renderStartupQuestion,renderStartupSetting} from '/component.mjs';
    const ok=async()=>({ok:true});
    if(document.querySelector('#hooks')){
      renderStartupQuestion(document.querySelector('#hooks'),{id:'fixture-hooks',provider:'Codex',project:'termfleet',kind:'hooks-review',hookCount:3},{onApprove:ok,onDefer:ok});
      renderStartupQuestion(document.querySelector('#folder'),{id:'fixture-folder',provider:'Claude',project:'termfleet',kind:'folder-trust'},{onApprove:ok,onDefer:ok});
    }else{
      renderStartupSetting(document.querySelector('#off'),undefined,{project:'/fixture/termfleet',onChange:ok});
      renderStartupSetting(document.querySelector('#on'),{enabled:true,scope:'all',project:null,autoApprovedToday:4},{project:'/fixture/termfleet',onChange:ok});
    }
    window.previewReady=true;</script>`;
  routes.set('/card-component', html(pieces['card-a'].css, '<link rel="stylesheet" href="/component.css"><div id="hooks"></div><div style="height:16px"></div><div id="folder"></div>', componentScript));
  routes.set('/setting-component', html(pieces['setting-b'].css, '<link rel="stylesheet" href="/component.css"><div class="both"><div><p class="state">כבוי (כמו היום)</p><div id="off"></div></div><div><p class="state">מופעל</p><div id="on"></div></div></div>', componentScript));
  for (const [size, width] of [['phone', 390], ['desktop', 1440]]) {
    for (const part of ['card', 'setting']) {
      const files = [];
      for (const source of ['approved', 'component']) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${base}/${part}-${source}`);
        if (source === 'component') await page.waitForFunction(() => window.previewReady);
        await page.evaluate(() => document.fonts.ready);
        if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error(`Overflow: ${part}-${size}-${source}`);
        const file = path.join(output, `${part}-${size}-${source}.png`);
        await page.locator('main').screenshot({ path: file }); record(file); files.push(file);
      }
      // Each side retains the original screenshot pixels; the sheet is only a labeled comparison.
      const images = files.map(file => `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`);
      const sheet = `<!doctype html><html><meta charset="utf-8"><style>body{margin:0;padding:20px;background:#09090b;color:#eee;font:14px sans-serif}h1{font-size:18px;font-weight:500}p{color:#aaa}.pair{display:flex;gap:20px;align-items:flex-start}.pair>div{flex:none}img{display:block;max-width:none;border:1px solid #333}</style><h1>${part} · ${size} · isolated component preview</h1><p>Approved reference (left) / built component (right). Sample data only; no notification, app wiring or live delivery.</p><div class="pair">${images.map((image, i) => `<div><p>${i ? 'Built component' : 'Approved reference'}</p><img src="${image}"></div>`).join('')}</div></html>`;
      await page.unroute('**/*');
      await page.setViewportSize({ width: (width >= 900 ? 760 : width) * 2 + 64, height: 1000 });
      await page.setContent(sheet);
      await page.evaluate(() => Promise.all([...document.images].map(image => image.decode())));
      const file = path.join(output, `${part}-${size}-comparison.png`);
      await page.screenshot({ path: file, fullPage: true }); record(file);
      await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    }
  }
  const preview = '<!doctype html><html><meta charset="utf-8"><title>Startup components — isolated preview</title><style>body{font:16px system-ui;background:#0a0a0b;color:#eee;margin:24px}img{display:block;max-width:100%;margin:20px 0}a{color:#dcb875}</style><h1>Isolated startup components</h1><p>Not an integrated app. Notification and real delivery are not implemented here. Fixture counts match approved samples; they are not runtime data.</p>' + hashes.filter(row => row.file.includes('comparison')).map(row => `<h2>${row.file}</h2><a href="${row.file}"><img src="${row.file}" alt="${row.file}"></a>`).join('') + '</html>';
  fs.writeFileSync(path.join(output, 'index.html'), preview);
  fs.writeFileSync(path.join(output, 'evidence.json'), JSON.stringify({ kind: 'isolated-component-preview', generated: new Date().toISOString(), approvedSource: approved, localFonts: fonts, externalRequests: 'blocked', files: hashes }, null, 2) + '\n');
  console.log(JSON.stringify({ output, files: hashes }, null, 2));
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
