import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../scripts/termfleet-team.mjs', import.meta.url));
// Execute the real CLI and ledger writer; isolate caller, transport and receipt authorities.
const loader = `
export async function load(url, context, next) {
 let code;
 if(url.endsWith('/scripts/termfleet-child.mjs')) code='export * from '+JSON.stringify(url+'?actual')+';export const resolveCaller=()=>({kind:"bot",botId:"aaaaaaaaaaaa",name:"Audit"});';
 if(url.endsWith('/scripts/lib/bot-caller.mjs')) code='export * from '+JSON.stringify(url+'?actual')+';export const resolveBotCaller=()=>({botFolder:process.env.AUDIT_BOT_FOLDER});';
 if(url.endsWith('/termcontrol/bridge/orchestrate.mjs')) code=\`
  import fs from 'node:fs';
  export * from '\${url}?actual';
  const pane={id:'worker',provider:'opencode',sessionId:'session',turn:'working',project:'test'};
  export const fleetPanes=async()=>[pane];
  export const resolvePane=()=>({pane});
  export const delegate=async(p,text,options)=>{fs.writeFileSync(process.env.AUDIT_SENT,JSON.stringify({text,options}));return {held:process.env.AUDIT_HELD==='1'};};
 \`;
 if(url.endsWith('/termcontrol/bridge/delivery.mjs')) code=\`
  export * from '\${url}?actual';
  export const confirmReceipt=async()=>({received:process.env.AUDIT_RECEIVED!=='0',queued:false,notes:[],message:'receipt fixture'});
 \`;
 return code ? {format:'module',shortCircuit:true,source:code} : next(url,context);
}
`;

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-observe-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const req = path.join(dir, 'requirements');
  fs.mkdirSync(req);
  const ledger = path.join(req, 'ledger.jsonl');
  fs.writeFileSync(ledger, JSON.stringify({ e: 'capture', id: 'R-1', n: 1, msgId: 'original', words: 'Keep the existing task running', source: 'bot:aaaaaaaaaaaa', project: 'test', at: 1, topics: [] }) + '\n');
  const loaderFile = path.join(dir, 'loader.mjs');
  fs.writeFileSync(loaderFile, loader);
  const sent = path.join(dir, 'sent.json');
  return { ledger, dir, sent, run(args, extra = {}) {
    return spawnSync(process.execPath, ['--experimental-loader', loaderFile, script, ...args], {
      encoding: 'utf8', env: { ...process.env, TC_CONFIG_DIR: dir, TERMFLEET_REQ_DIR: req,
        XDG_DATA_HOME: path.join(dir, 'data'), TERMFLEET_DAEMON_SOCKET: path.join(dir, 'absent.sock'),
        AUDIT_BOT_FOLDER: dir, AUDIT_SENT: sent, ...extra },
    });
  } };
}

test('coordination send retains a receipt without assigning mentioned requests', t => {
  const f = fixture(t), before = fs.readFileSync(f.ledger, 'utf8');
  const result = f.run(['send', 'worker', '--observe', 'Discuss R-1 ownership only', '--json']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).received, true);
  assert.equal(fs.readFileSync(f.ledger, 'utf8'), before);
  assert.equal(fs.existsSync(path.join(f.dir, 'helpers.json')), false);
  const sent = JSON.parse(fs.readFileSync(f.sent));
  assert.match(sent.text, /coordination.*does not (?:assign|transfer)/i);
  assert.equal(sent.options.requirements, null);
  assert.match(sent.options.delivery, /^D-[0-9a-f]{8}$/);
});

test('queued coordination never enrolls a helper and ordinary send still assigns', t => {
  const f = fixture(t), before = fs.readFileSync(f.ledger, 'utf8');
  const queued = f.run(['send', 'worker', '--observe', 'Discuss R-1', '--json'], { AUDIT_HELD: '1' });
  assert.equal(queued.status, 0, queued.stderr);
  assert.equal(JSON.parse(queued.stdout).queued, true);
  assert.equal(fs.readFileSync(f.ledger, 'utf8'), before);
  assert.equal(fs.existsSync(path.join(f.dir, 'helpers.json')), false);
  const normal = f.run(['send', 'worker', 'Continue R-1', '--json']);
  assert.equal(normal.status, 0, normal.stderr);
  assert.match(fs.readFileSync(f.ledger, 'utf8'), /"e":"assign"/);
});

test('coordination refuses authority/interrupt flags before sending and still refuses missing receipts', t => {
  for (const flag of ['--req', '--owner-words', '--interrupt']) {
    const f = fixture(t);
    const result = f.run(['send', 'worker', '--observe', flag, 'R-1', 'question']);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /observe.*cannot|cannot.*observe/i);
    assert.equal(fs.existsSync(f.sent), false);
  }
  const f = fixture(t);
  const result = f.run(['send', 'worker', '--observe', 'Discuss R-1'], { AUDIT_RECEIVED: '0' });
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(fs.readFileSync(f.ledger, 'utf8'), /"e":"assign"/);
});

test('coordination is send-only and preserves caller spoof rejection', t => {
  for (const command of ['ask', 'start', 'follow']) {
    const f = fixture(t);
    const result = f.run([command, 'worker', '--observe', 'Discuss R-1']);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /supported only for send/);
    assert.equal(fs.existsSync(f.sent), false);
  }
  const f = fixture(t);
  const result = f.run(['send', 'worker', '--observe', '--from', 'forged', 'Discuss R-1']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /cannot choose a terminal caller/);
  assert.equal(fs.existsSync(f.sent), false);
});
