import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { call } from '../../core/client.mjs';
import { ChatRunner } from '../../runner/runner.mjs';
import { buildChat } from '../build.mjs';

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function until(check) {
  for (let i = 0; i < 500; i++) { const result = await check(); if (result) return result; await sleep(20); }
  throw Error('Private fixture condition timed out');
}
const root = mkdtempSync(join(tmpdir(), 'tc-trial-ui-'));
process.env.TC_CONFIG_DIR = join(root, 'auth');
const { createAccount, verify, mintSession } = await import('../../bridge/accounts.mjs');
const { createTrialChatHandler } = await import('../gateway.mjs');
createAccount('trial@example.test', 'fixture-only-password');
const session = mintSession(verify('trial@example.test', 'fixture-only-password'));
let build;
export async function fixture(t, { hang = false, enabled = true } = {}) {
  build ??= buildChat(join(root, 'assets')); await build;
  const directory = mkdtempSync(join(root, 'record-')), conversation = randomUUID();
  const sources = ['owner', 'bot', 'agent'].map(role => ({ id: randomUUID(), conversation, run: randomUUID(), sender: role === 'bot' ? 'health-coach' : role, role, token: randomUUID() }));
  writeFileSync(join(directory, 'config.json'), JSON.stringify({ sources }));
  const bin = join(directory, 'bin'); mkdirSync(bin);
  const script = `#!/usr/bin/env node
(async()=>{let input='';for await(const part of process.stdin)input+=part;const p=JSON.parse(input);
const event=(kind,body={})=>console.log(JSON.stringify({type:'assistant',message:{content:[{type:'text',text:JSON.stringify({protocol:'tc-run/1',...p.identity,kind,...body})}]}}));
event('received');if(process.env.FIXTURE_HANG==='yes'){event('progress',{text:'Checking your plan',step:1,total:3});setInterval(()=>{},1000);}else event('result',{decision:{reply:'Your plan is ready.'}});
})();`;
  writeFileSync(join(bin, 'claude'), script, { mode: 0o700 });
  const core = spawn(process.execPath, ['termcontrol/core/service.mjs', directory], { stdio: ['ignore', 'pipe', 'pipe'] });
  core.stdout.resume(); core.stderr.resume();
  await until(async () => { try { return (await call(directory, sources[0].token, 'GET', '/view')).status === 200; } catch { return false; } });
  const runner = await new ChatRunner({ directory, sources, provider: 'claude', model: 'sonnet', cwd: directory,
    env: { ...process.env, TC_CLAUDE_BIN: join(bin, 'claude'), TC_CODEX_BIN: join(bin, 'claude'), PATH: `${bin}:${process.env.PATH}`, FIXTURE_HANG: hang ? 'yes' : 'no' } }).open();
  let ingress = enabled;
  const handler = createTrialChatHandler({ runner, allowMessages: async () => ingress, assetsDirectory: join(root, 'assets') });
  const server = createServer(async (req, res) => { if (!(await handler(req, res, new URL(req.url, 'http://private')))) { res.writeHead(404); res.end(); } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    await runner.stop(); await runner.draining;
    if (core.exitCode === null) { const exit = once(core, 'exit'); core.kill('SIGTERM'); await exit; }
    rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`, cookie = `tc_session=${session.value}`;
  const api = async (path, body, headers = {}) => {
    const response = await fetch(`${base}/api/trial-chat${path}`, { headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  };
  return { directory, runner, base, cookie, conversation, api, setIngress: value => { ingress = value; }, sources };
}
export const tinyPicture = { name: 'Workout sound picker', type: 'image/png', data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aMZkAAAAASUVORK5CYII=' };
export function approvedPicture() {
  const html = readFileSync('openspec/changes/rebuild-termcontrol-message-core/mockups/option-a.html', 'utf8');
  const data = html.match(/data:image\/(?:png|svg\+xml);base64,[A-Za-z0-9+/=]+/)[0];
  return { name: 'Workout sound picker', type: data.startsWith('data:image/png') ? 'image/png' : 'image/svg+xml', data };
}
