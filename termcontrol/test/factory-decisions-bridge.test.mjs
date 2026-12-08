// Factory decision cards on the REAL bridge (Noam 8 Dec 2026, freeze exception "חריגה מההקפאה: כרטיס ישיר").
// Before the change the bridge has no route for an outside caller, so the factory's card is refused (401) and
// Noam never sees it. This starts the bridge on a private port and folder and walks the runner's contract:
// key made on first start, card made once, tap written, tap read back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const readKey = (file) => { try { return fs.readFileSync(file, 'utf8').trim(); } catch { return ''; } };

test('the factory runner posts a card on the real bridge and reads Noam\'s tap back', { timeout: 60000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-factory-bridge-'));
  const home = path.join(tmp, 'home'), configDir = path.join(tmp, 'cfg');
  for (const dir of [home, configDir]) fs.mkdirSync(dir, { recursive: true });
  const keyFile = path.join(home, '.config', 'termfleet', 'factory-key');
  const port = 7300 + Math.floor(Math.random() * 250), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], {
    env: { ...process.env, HOME: home, TC_PORT: String(port), TC_CONFIG_DIR: configDir, TC_HOST: '127.0.0.1', TC_BOTS_HOME: path.join(home, 'bots'), TC_NO_AGENT_HEALTH: '1', TC_FACTORY_KEY_FILE: keyFile },
    stdio: 'ignore',
  });
  try {
    let up = false;
    for (let i = 0; i < 120 && !up; i++) { try { await fetch(`${base}/login`); up = true; } catch { await wait(150); } }
    assert.ok(up, 'the bridge started');
    const key = readKey(keyFile);
    const call = async (method, p, body, headers = { 'x-termfleet-factory-key': key }) => {
      const response = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
      let data = null; try { data = await response.json(); } catch { /* not JSON */ }
      return { status: response.status, body: data };
    };
    const card = { id: 'TEST-1', title: 'בדיקה', text: 'כרטיס בדיקה', options: [{ value: 'approve', label: 'כן' }, { value: 'reject', label: 'לא' }] };

    const made = await call('POST', '/api/factory/decisions', card);
    assert.equal(made.status, 201, 'the factory card is accepted');
    assert.deepEqual(made.body, { id: 'TEST-1', state: 'pending', answer: null });
    assert.match(key, /^[A-Za-z0-9_-]{43}$/, 'the key was made on first start');
    assert.equal(fs.statSync(keyFile).mode & 0o777, 0o600);
    assert.equal((await call('POST', '/api/factory/decisions', card)).status, 200, 'the same id returns the existing card');
    assert.equal((await call('POST', '/api/factory/decisions', card, {})).status, 401, 'no key is refused');
    assert.equal((await call('POST', '/api/factory/decisions', card, { 'x-termfleet-factory-key': 'wrong' })).status, 401, 'a wrong key is refused');
    assert.equal((await call('POST', '/api/factory/answer', { id: 'TEST-1', value: 'approve' }, {})).status, 401, 'tapping needs sign-in');

    // Noam's tap, written the way the phone's answer route writes it (the store behind the route).
    const { FactoryDecisions } = await import('../bridge/factory-decisions.mjs');
    new FactoryDecisions({ dir: configDir }).answer('TEST-1', { value: 'approve' });
    const read = await call('GET', '/api/factory/decisions/TEST-1');
    assert.equal(read.status, 200);
    assert.equal(read.body.state, 'answered');
    assert.equal(read.body.answer.value, 'approve');
    assert.equal(read.body.answer.label, 'כן');
    const answered = await call('GET', '/api/factory/decisions?state=answered');
    assert.deepEqual(answered.body?.decisions?.map((d) => d.id), ['TEST-1']);
  } finally { child.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); }
});
