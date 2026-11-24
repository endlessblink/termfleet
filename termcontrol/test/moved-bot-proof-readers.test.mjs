// "Done" is judged by these readers, so each gives the same answer for a moved bot as it did from the old file, and says so when it cannot read.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { moveToRecord } from '../bridge/chat-record.mjs';
import { scanHelperLinks } from '../../scripts/link-check.mjs';

const scripts = fileURLToPath(new URL('../../scripts/', import.meta.url)), id = 'aaaabbbbcccc';
test('seen-proof, state-now, real-reply-quality, the scorecard, link-check and the fixture recorder read a moved bot as before', async (t) => {
  const root = fs.mkdtempSync('/tmp/tc-pr-'); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // The seen proof writes its file next to itself, so it runs from a copy of the code.
  const code = path.join(root, 'code'); fs.mkdirSync(code);
  for (const d of ['scripts', 'termcontrol/bridge', 'termcontrol/core', 'termcontrol/app', 'shared']) fs.cpSync(path.join(scripts, '..', d), path.join(code, d), { recursive: true });
  const bots = path.join(root, '.config/termcontrol/bots'), folder = path.join(bots, id); fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(folder, 'bot.json'), JSON.stringify({ id, generationId: 'g', provider: 'codex', name: 'Reader fixture' }));
  const now = Date.now();
  fs.writeFileSync(path.join(folder, 'chat.jsonl'), [{ id: 'o', at: now - 90_000, role: 'operator', origin: 'owner', text: 'please check the SEENWORD now' }, { id: 's', at: now - 80_000, role: 'activity', text: 'step' },
    { id: 'b', at: now - 60_000, role: 'bot', answered: now - 85_000, text: 'About: the check. SEENWORD is there.' }].map((r) => JSON.stringify(r)).join('\n') + '\n');
  // The record needs Node 22; an older one refuses, it does not answer.
  const env = { PATH: `${path.dirname(process.execPath)}:${process.env.PATH}`, HOME: root, XDG_DATA_HOME: path.join(root, 'data') };
  const run = (bin, ...args) => { const r = spawnSync(bin, args, { encoding: 'utf8', env, cwd: code }); return { status: r.status, out: r.stdout, err: r.stderr.replace(/\(node:.*|\(Use.*/g, '').trim() }; };
  const node = (script, ...args) => run(process.execPath, path.join(code, 'scripts', script), ...args);
  const since = new Date(now - 3600e3).toISOString(), local = new Date(now - 3600e3 - new Date().getTimezoneOffset() * 60e3 - 12 * 3600e3).toISOString().slice(0, 16);
  const steady = (s) => s.replace(/seen-[\dTZ.:-]+json/g, 'F').replace(/\d+(s|m|h)\b/g, 'T').replace(/State now \([^)]*\)/, '');
  const read = () => ({
    seen: (({ status, out }) => [status, steady(out).replace(/Proof: .*/, 'Proof')])(node('seen-proof.mjs', '--bot', 'Reader fixture', '--expect', 'SEENWORD', '--since', String(now - 3600e3))),
    seenById: node('seen-proof.mjs', '--bot', id, '--expect', 'SEENWORD', '--since', String(now - 3600e3)).status,
    notSeen: node('seen-proof.mjs', '--bot', id, '--expect', 'NEVERSAID', '--since', String(now - 3600e3)).status,
    state: steady(node('state-now.mjs').out), quality: node('real-reply-quality.mjs', '--since', since).out,
    score: run('/usr/bin/python3', path.join(code, 'scripts/real-use-scorecard.py'), '--since', local, '--json', '--events-db', '/nonexistent.db').out,
    links: JSON.stringify(scanHelperLinks(bots, { now, host: { version: 1, observedAt: now, paused: false, draining: false } })),
    fixture: (() => { node('record-chat-fixture.mjs', id, '0', '2', path.join(root, 'out.jsonl')); return fs.readFileSync(path.join(root, 'out.jsonl'), 'utf8'); })(),
  });
  const before = read();
  assert.equal(before.seen[0], 0); assert.equal(before.seenById, 0); assert.equal(before.notSeen, 1); assert.match(before.state, /Reader fixture/); assert.match(before.quality, /Reader fixture/); assert.match(before.score, /Reader fixture/);
  await moveToRecord(folder, { approved: true });
  assert.equal(fs.existsSync(path.join(folder, 'chat.jsonl')), false);
  assert.deepEqual(read(), before, 'every reader gives the same answer from the record');
  // A record that cannot be read is an error everywhere, never a quiet bot or an old answer.
  fs.renameSync(path.join(folder, 'record/record.sqlite'), path.join(folder, 'record/gone'));
  fs.writeFileSync(path.join(folder, 'chat.jsonl'), '{"id":"x","at":1,"role":"bot","text":"SEENWORD"}\n');
  assert.notEqual(node('seen-proof.mjs', '--bot', id, '--expect', 'SEENWORD', '--since', '0', '--no-reply').status, 0);
  assert.match(node('state-now.mjs').out, /CHAT NOT READABLE/); assert.equal(node('real-reply-quality.mjs', '--since', since).status, 1);
  assert.notEqual(run('/usr/bin/python3', path.join(code, 'scripts/real-use-scorecard.py'), '--since', local, '--json').status, 0);
  assert.ok(scanHelperLinks(bots, { now, host: { version: 1, observedAt: now, paused: false, draining: false } }).unknown.includes(id));
});
