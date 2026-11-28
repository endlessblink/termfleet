// The explicit commands only, as a person would run them: one bot's chat moves onto the record and back, and nothing is lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scripts = fileURLToPath(new URL('../../scripts/', import.meta.url)), id = '92e6640f5c55';
test('one bot\'s chat moves onto the record with approval only, and comes back whole', (t) => {
  const root = fs.mkdtempSync('/tmp/tc-cli-'), folder = path.join(root, 'bots', id);
  t.after(() => { spawnSync('/usr/bin/sleep', ['0.3']); fs.rmSync(root, { recursive: true, force: true }); });
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(folder, 'bot.json'), JSON.stringify({ id, name: 'Fixture' }));
  const chat = [{ id: 'a', at: 1, role: 'operator', text: 'first' }, { id: 'b', at: 2, role: 'bot', text: 'answer' }].map((r) => JSON.stringify(r)).join('\n') + '\n';
  fs.writeFileSync(path.join(folder, 'chat.jsonl'), chat, { mode: 0o600 });
  const run = (action) => { const r = spawnSync(process.execPath, [path.join(scripts, 'chat-record.mjs'), action, id], { encoding: 'utf8', env: { ...process.env, TC_CONFIG_DIR: root } }); let json = null; try { json = JSON.parse(r.stdout); } catch { /* no answer */ } return { status: r.status, json, err: r.stderr }; };
  const status = run('status');
  assert.equal(status.json?.store, 'file', 'there is a command that says where a chat lives');
  const refused = run('on');
  assert.equal(refused.status, 1); assert.match(refused.err, /not approved/); assert.equal(fs.readFileSync(path.join(folder, 'chat.jsonl'), 'utf8'), chat);
  fs.writeFileSync(path.join(root, 'new-base-approved.json'), JSON.stringify({ approvedAt: new Date().toISOString(), screen: 'fixture', bots: [id] }));
  const on = run('on');
  assert.equal(on.json?.store, 'record', on.err); assert.equal(on.json.rows, 2); assert.equal(fs.existsSync(path.join(folder, 'chat.jsonl')), false);
  const off = run('off');
  assert.equal(off.json?.store, 'file', off.err); assert.equal(fs.readFileSync(path.join(folder, 'chat.jsonl'), 'utf8'), chat); assert.equal(fs.existsSync(path.join(folder, 'record')), false);
});
