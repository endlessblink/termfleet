import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';

test('actual brain subprocess uses restricted cwd, stdin and fixed arguments; prior cwd behavior fails the same check', { timeout: 10000 }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-file-command-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const checkout = path.join(root, 'checkout'), ordinaryCwd = path.join(root, 'ordinary-bot-folder');
  fs.mkdirSync(checkout); fs.mkdirSync(ordinaryCwd);
  const fake = path.join(root, 'fake-claude'), capture = path.join(root, 'capture.json');
  const fakeSource = `#!${process.execPath}
const fs = require('node:fs');
const input = fs.readFileSync(0, 'utf8');
fs.writeFileSync(${JSON.stringify(capture)}, JSON.stringify({ cwd: process.cwd(), input, args: process.argv.slice(2),
  authorityEnv: Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(TERMFLEET_|TC_)/.test(key))) }));
console.log(JSON.stringify({ type: 'system', subtype: 'init', session_id: 'fixture-session', model: 'fixture' }));
console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'The controlled file result is saved.' }));
`;
  fs.writeFileSync(fake, fakeSource, { mode: 0o700 });
  const digest = createHash('sha256').update(fakeSource).digest('hex');
  const policyUrl = new URL('../../scripts/lib/provider-launch-policy.mjs', import.meta.url).href;
  const botsUrl = new URL('../bridge/bots.mjs', import.meta.url).href;
  const policy = path.join(root, 'fixture-policy.mjs'), loader = path.join(root, 'fixture-loader.mjs');
  fs.writeFileSync(policy, `import fs from 'node:fs';import {createHash} from 'node:crypto';
export function assertProviderLaunch(provider, options) {
  if(provider !== 'claude' || options?.surface !== 'bot-brain' || createHash('sha256').update(fs.readFileSync(${JSON.stringify(fake)})).digest('hex') !== ${JSON.stringify(digest)}) throw Error('Not the controlled fake provider');
  return {allowed:true};
}\n`);
  fs.writeFileSync(loader, `import {registerHooks,syncBuiltinESMExports} from 'node:module';
import childProcess from 'node:child_process';import {pathToFileURL} from 'node:url';
const spawn=childProcess.spawn;childProcess.spawn=function(bin,...args){if(bin!==${JSON.stringify(fake)})throw Error('Real executables are forbidden in this fixture');return spawn.call(this,bin,...args);};syncBuiltinESMExports();
registerHooks({resolve(specifier,context,next){const result=next(specifier,context);return result.url===${JSON.stringify(policyUrl)}?{url:pathToFileURL(${JSON.stringify(policy)}).href,shortCircuit:true}:result;},
load(url,context,next){const result=next(url,context);if(url===${JSON.stringify(botsUrl)}&&process.argv.includes('--prior-cwd')){const source=String(result.source);if(!source.includes('cwd: command.cwd || bot.cwd,'))throw Error('Prior-source control no longer matches');return {...result,source:source.replace('cwd: command.cwd || bot.cwd,','cwd: bot.cwd,')};}return result;}});\n`);
  const driver = path.join(root, 'driver.mjs'), resultFile = path.join(root, 'result.json');
  const sessionId = randomUUID(), originalSession = randomUUID();
  const prompt = '--resume and $(shell words) are only original request data.\nSave the controlled edit.';
  fs.writeFileSync(driver, `import fs from 'node:fs';import {runBrain} from ${JSON.stringify(botsUrl)};
const result=await runBrain({id:'aaaaaaaaaaaa',name:'Private fixture',provider:'claude',cwd:${JSON.stringify(ordinaryCwd)},sessions:{claude:{id:${JSON.stringify(originalSession)}}},callerToken:'runbot-fixture-token',steerFolder:'/fixture/steer',requirementsContext:{url:'http://runbot.invalid',turnId:'runbot-turn',generationId:'runbot-generation',advisory:'/fixture/advisory'}},${JSON.stringify(prompt)},{
 bins:{claude:${JSON.stringify(fake)}},extras:{continuationFiles:{checkout:${JSON.stringify(checkout)},sessionId:${JSON.stringify(sessionId)}}},
 env:{PATH:${JSON.stringify(process.env.PATH || '/usr/bin:/bin')},TERMFLEET_GENTLE_BRAINS:'0',TERMFLEET_BOT_CALLER_TOKEN:'inherited-fixture-token',TERMFLEET_BOT_BRIDGE_URL:'http://fixture.invalid',TERMFLEET_BOT_TURN_ID:'inherited-turn',TERMFLEET_BOT_GENERATION_ID:'inherited-generation',TERMFLEET_REQUIREMENTS_ADVISORY:'inherited-advisory',TERMFLEET_BOT_STEER:'/inherited/steer',TERMFLEET_BOT_ID:'inherited-bot',TERMFLEET_BOT_NAME:'Inherited name',TERMFLEET_TEAM_AUTHORITY:'poisoned',TC_CONFIG_DIR:'/inherited/config',TC_BOT_FULL_TOOLS:'1'},
 onUsage:()=>{},timeoutMs:2000,idleMs:1000});fs.writeFileSync(${JSON.stringify(resultFile)},JSON.stringify(result));\n`);
  const run = async prior => {
    const child = spawn(process.execPath, ['--import', loader, driver, ...(prior ? ['--prior-cwd'] : [])], {
      env: { PATH: process.env.PATH || '/usr/bin:/bin', HOME: root, XDG_DATA_HOME: path.join(root, 'data') }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = ''; child.stderr.on('data', bytes => { stderr += bytes; });
    child.stdout.resume();
    const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
    assert.equal(code, 0, stderr);
    const result = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
    assert.equal(result.error, null); assert.equal(result.code, 0);
    assert.equal(result.text, 'The controlled file result is saved.');
    return JSON.parse(fs.readFileSync(capture, 'utf8'));
  };
  const observed = await run(false);
  assert.equal(observed.cwd, checkout);
  assert.equal(observed.input, prompt);
  assert.deepEqual(observed.authorityEnv, {}, 'inherited bot mutation authority is stripped');
  assert.deepEqual(observed.args, ['--safe-mode', '--restricted', '--setting-sources', '',
    '--settings', '{"disableAllHooks":true}', '--disable-slash-commands', '--no-chrome',
    '-p', '--output-format', 'stream-json', '--verbose', '--tools', 'Read,Glob,Grep,Edit,Write',
    '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--permission-mode', 'acceptEdits',
    '--permission-prompts', 'none', '--no-session-persistence', '--session-id', sessionId]);
  const prior = await run(true);
  assert.equal(prior.cwd, ordinaryCwd);
  assert.notEqual(prior.cwd, checkout, 'the regression check rejects the prior source behavior');
  assert.equal(prior.input, prompt);
});
