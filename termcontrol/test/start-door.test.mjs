// One start door: a bot's start request is one stored entry (asked, then started or refused with a reason), whatever the bot has
// left over in its saved queue, on the old file and on the record. Stand-in app and stand-in bot only; no real terminal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../scripts/lib/start-door-scenario.mjs', import.meta.url));
const run = (o) => new Promise((resolve, reject) => {
  const c = spawn(process.execPath, [script, JSON.stringify(o)], { stdio: ['ignore', 'pipe', 'pipe'] }); let out = '', err = '';
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; });
  c.on('close', () => { try { resolve(JSON.parse(out.trim().split('\n').at(-1))); } catch { reject(Error(`scenario: ${err.slice(-800)} ${out.slice(-300)}`)); } });
});
const start = (...extra) => ({ command: { args: ['start', '--provider', 'codex', '--why', 'a small well specified check', '--task', 'Look at the project and report one line', '--cwd', '$PROJECT', '--no-req', 'a private check', '--no-wait', ...extra] } });
const answer = (r) => ({ status: r.status, started: r.requests.length, helpers: r.helpers, handoffs: r.handoffs, entries: r.entries.map((e) => [e.state, e.reason ?? null, e.pane ?? null]), shown: r.shown });
const question = { id: 'q1', at: 2, role: 'bot', text: '', question: { text: 'May I publish it?', options: ['Approve', 'Decline'] } };

test('the same start, with and without a leftover saved row, on the old file and on the record: one identical answer', { timeout: 240000 }, async () => {
  const all = []; for (const o of [{}, { leftover: true }, { moved: true }, { moved: true, leftover: true }]) all.push(await run({ ...start(), ...o }));
  for (const r of all) assert.deepEqual(answer(r), answer(all[0]));
  assert.deepEqual(answer(all[0]), { status: 0, started: 1, helpers: 1, handoffs: ['Look at the project and report one line'], entries: [['started', null, 'terminal-standin']], shown: 0 }, all[0].err);
  assert.equal(all[1].queued.length, 1, 'the leftover row itself is untouched');
  for (const r of all) assert.doesNotMatch(r.prompt, /termfleet-team start --provider codex --project-id/, 'no second command is taught');
});

test('a refused start is stored with its plain reason, and the reason reaches the bot', { timeout: 240000 }, async () => {
  for (const o of [{}, { moved: true, leftover: true }]) {
    const app = await run({ ...start(), ...o, refuse: 'Codex launch denied: the plan limit is reached' });
    assert.equal(app.status, 3); assert.equal(app.entries.length, 1); assert.equal(app.entries[0].state, 'refused'); assert.match(app.entries[0].reason, /plan limit is reached/); assert.match(app.err, /plan limit is reached/);
    const why = await run({ ...o, command: { args: ['start', '--provider', 'codex', '--task', 'x', '--cwd', '$PROJECT', '--no-req', 'private', '--no-wait'] } });
    assert.notEqual(why.status, 0); assert.equal(why.requests.length, 0); assert.deepEqual(why.entries.map((e) => e.state), ['refused']); assert.ok(why.entries[0].reason.length > 10);
    const folder = await run({ ...o, command: { args: ['start', '--provider', 'codex', '--why', 'a small well specified check', '--task', 'x', '--cwd', '/nowhere-at-all', '--no-req', 'private', '--no-wait'] } });
    assert.deepEqual(folder.entries.map((e) => e.state), ['refused']); assert.match(folder.entries[0].reason, /does not exist/);
  }
});

test('a start by project uses his own request words, through the same door, and waits for an open approval', { timeout: 240000 }, async () => {
  const command = { args: ['start', '--provider', 'codex', '--project-id', 'private-project', '--json', '--no-wait'] };
  for (const o of [{}, { leftover: true, moved: true }]) {
    const r = await run({ ...o, command });
    assert.equal(r.status, 0, r.err); assert.equal(r.requests.length, 1); assert.deepEqual([r.requests[0].cwd, r.requests[0].near], ['project', true]); assert.match(r.requests[0].task, /RUNCMD now/);
    assert.deepEqual(r.entries.map((e) => [e.state, e.pane]), [['started', 'terminal-standin']]);
    const held = await run({ ...o, command, rows: [question] });
    assert.notEqual(held.status, 0); assert.equal(held.requests.length, 0); assert.equal(held.entries[0].state, 'refused'); assert.match(held.entries[0].reason, /question|approval/);
  }
});

test('the child command goes through the same door', { timeout: 120000 }, async () => {
  for (const o of [{}, { leftover: true }]) {
    const r = await run({ ...o, command: { script: 'termfleet-child.mjs', args: ['spawn', '--provider', 'codex', '--why', 'a small well specified check', '--task', 'Look at it', '--cwd', '$PROJECT'] } });
    assert.equal(r.status, 0, r.err); assert.deepEqual(r.entries.map((e) => [e.state, e.pane]), [['started', 'terminal-standin']]);
  }
});
