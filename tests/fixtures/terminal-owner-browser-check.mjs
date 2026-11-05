import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {enterPrivateHarness} from '../../scripts/lib/private-process-boundary.mjs';

// The mounted private home, network and PID namespace precede Vite and Chromium.
const boundary = enterPrivateHarness('tf-terminal-browser-');
if (boundary) {
  const source = fs.realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
  const root = fs.mkdtempSync('/tmp/tf-browser-');
  try {
    const modules = path.join(source, 'node_modules');
    const families = ['grid-feed-status.spec.ts', 'exclusive-owner-child.spec.ts'];
    for (const family of families) fs.accessSync(path.join(source, 'tests', family));
    fs.symlinkSync(modules, path.join(root, 'node_modules'), 'dir');
    const viteConfig = path.join(root, 'vite.config.mjs');
    fs.writeFileSync(viteConfig, `import {defineConfig} from ${JSON.stringify(path.join(modules, 'vite/dist/node/index.js'))};
import react from ${JSON.stringify(path.join(modules, '@vitejs/plugin-react/dist/index.js'))};
export default defineConfig({root:${JSON.stringify(source)},plugins:[react({exclude:[/node_modules/,/vite-cache/]})],cacheDir:${JSON.stringify(path.join(root, 'vite-cache'))},server:{hmr:false,host:'127.0.0.1',port:5177,strictPort:true,fs:{allow:${JSON.stringify([source, root])}}}});`);
    const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
    const command = [process.execPath, path.join(modules, 'vite/bin/vite.js'), '--configLoader', 'native', '--config', viteConfig].map(quote).join(' ');
    const config = path.join(root, 'playwright.config.mjs');
    const reportFile = path.join(root, 'report.json');
    fs.writeFileSync(config, `import {defineConfig} from ${JSON.stringify(path.join(modules, '@playwright/test/index.mjs'))};
export default defineConfig({testDir:${JSON.stringify(path.join(source, 'tests'))},testMatch:${JSON.stringify(families)},outputDir:${JSON.stringify(path.join(root, 'results'))},workers:1,retries:0,reporter:[['json',{outputFile:${JSON.stringify(reportFile)}}]],timeout:45000,use:{headless:true},webServer:{command:${JSON.stringify(command)},url:'http://127.0.0.1:5177',reuseExistingServer:false,timeout:60000}});`);
    const result = spawnSync(process.execPath, [path.join(modules, '@playwright/test/cli.js'), 'test', '--config', config], {
      cwd: source, env: process.env, encoding: 'utf8', timeout: 360000, maxBuffer: 16 * 1024 * 1024,
    });
    if (result.error || result.signal || result.status !== 0) throw Error(`Private browser checks failed: ${result.error?.message || result.signal || result.status}\n${result.stdout}\n${result.stderr}`);
    const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
    const counts = new Map(families.map(name => [name, 0]));
    const visit = suites => {
      for (const suite of suites) {
        for (const spec of suite.specs || []) {
          const file = path.basename(spec.file || suite.file || '');
          if (!counts.has(file) || !spec.ok || !spec.tests?.length) throw Error('Unexpected or unsuccessful browser specification.');
          for (const test of spec.tests) {
            if (test.status !== 'expected' || test.expectedStatus !== 'passed' || test.results?.length !== 1 || test.results[0].status !== 'passed') throw Error('Browser check failed, skipped or retried.');
            counts.set(file, counts.get(file) + 1);
          }
        }
        visit(suite.suites || []);
      }
    };
    visit(report.suites || []);
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
    if ([...counts.values()].some(count => count < 1) || report.errors?.length || report.stats?.expected !== total || report.stats?.unexpected !== 0 || report.stats?.flaky !== 0 || report.stats?.skipped !== 0) throw Error('Incomplete private browser evidence.');
    console.log(JSON.stringify({kind:'terminal-owner-browser-check',source,families:Object.fromEntries(counts),passed:total}));
  } finally {
    fs.rmSync(root, {recursive:true, force:true});
  }
}
