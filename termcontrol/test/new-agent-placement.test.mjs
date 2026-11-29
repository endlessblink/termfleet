import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { spawnArgs } from '../bridge/spawn.mjs';

const CLI = path.resolve('scripts/termfleet-child.mjs');
const project = { project: 'freelance-desk', cwd: '/synthetic/freelance-desk' };

test('a new agent is requested for its own project folder, never as a loose card', () => {
  const args = spawnArgs(project, 'claude', '/tmp/task.md');
  assert.equal(args[args.indexOf('--near') + 1], project.cwd);
  assert.equal(args[args.indexOf('--cwd') + 1], project.cwd);
  assert.ok(!args.includes('--separate'), 'must not ask to be separate');
  assert.ok(!args.includes('--replace'), 'must never replace an existing card');
});

test('the real launcher turns those arguments into a request that joins the project group', async () => {
  const dataHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-placement-'));
  let child;
  try {
    const dir = path.join(dataHome, 'terminal-workspace', 'child-requests'), home = path.join(dataHome, 'home'), bin = path.join(dataHome, 'bin');
    fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(home); fs.mkdirSync(bin);
    const runtimeProject = { ...project, cwd: path.join(dataHome, 'project') }; fs.mkdirSync(runtimeProject.cwd);
    fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\nprintf "  --effort <level> Effort level (low, medium, high)\\n"\n', { mode: 0o700 });
    const shim = path.join(dataHome, 'fixture-home.mjs');
    fs.writeFileSync(shim, `import os from 'node:os';const original=os.userInfo;os.userInfo=()=>({...original(),homedir:${JSON.stringify(home)}});`);
    fs.writeFileSync(path.join(dir, '.listener'), String(Date.now()));
    const task = path.join(dataHome, 'task.md');
    fs.writeFileSync(task, 'Draft the weekly summary for the freelance desk project.');
    child = spawn(process.execPath, ['--import', shim, CLI, ...spawnArgs(runtimeProject, 'claude', task), '--model', 'sonnet', '--effort', 'medium', '--why', 'a routine writing task', '--timeout', '5', '--no-start-app'], {
      env: { PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, XDG_DATA_HOME: dataHome, XDG_CONFIG_HOME: path.join(home, 'config'), XDG_CACHE_HOME: path.join(home, 'cache'),
        BOT_WORKFLOW_CHECKER: path.join(dataHome, 'absent-checker'), BOT_REGISTRY_PATH: path.join(dataHome, 'absent-registry') }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = ''; child.stderr.on('data', chunk => { stderr += chunk; }); child.stdout.resume();
    const exited = new Promise(resolve => child.on('exit', resolve));
    const timeout = setTimeout(() => child.kill('SIGKILL'), 10000);
    try {
      let request = null;
      for (let i = 0; i < 60 && !request && child.exitCode === null; i++) {
        const file = fs.readdirSync(dir).find(name => name.endsWith('.request.json'));
        if (file) {
          request = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
          fs.writeFileSync(path.join(dir, file.replace('.request.', '.result.')), JSON.stringify({ ok: true, requestId: request.requestId, childPaneId: 'terminal-placement-fixture', model: request.model, effort: request.effort }));
        } else await new Promise(resolve => setTimeout(resolve, 100));
      }
      assert.equal(await exited, 0, stderr);
      assert.ok(request, 'the launcher wrote a request');
      assert.equal(request.near, runtimeProject.cwd, 'asks the app to place it with this project');
      assert.equal(request.cwd, runtimeProject.cwd);
      assert.equal(request.model, 'sonnet'); assert.equal(request.effort, 'medium');
      assert.ok(!request.replace, 'no existing card is replaced');
    } finally { clearTimeout(timeout); }
  } finally { child?.kill(); fs.rmSync(dataHome, { recursive: true, force: true }); }
});
