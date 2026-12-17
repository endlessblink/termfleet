// Noam 12 Dec 2026 (plan Q.27): a plain terminal opened from the phone reports each command
// itself: started (working, with the command) and ended (idle, done, with the exit code), in
// the same per-terminal status file the agent hooks use, so the list can show it.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
import { fnv } from '../../scripts/lib/agent-status-paths.mjs';

const RC = path.resolve(import.meta.dirname, '../shell/termfleet.bash');
const PANE = 'terminal-11111111-1111-1111-1111-111111111111-22222222-2222-2222-2222-222222222222';

function run(lines, extra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-shell-status-')), home = path.join(root, 'home'), data = path.join(root, 'data'), trace = path.join(root, 'trace.jsonl');
  fs.mkdirSync(home);
  const status = path.join(data, 'terminal-workspace', 'agent-status', `pane-${fnv(PANE)}.json`);
  const result = spawnSync('bash', ['--rcfile', RC, '-i'], { input: lines.map((l) => l + '\n').join('') + 'exit\n', encoding: 'utf8', timeout: 20000, cwd: root,
    env: { HOME: home, XDG_DATA_HOME: data, PATH: process.env.PATH, TERMFLEET_PANE_ID: PANE, TERMFLEET_SHELL_TRACE: trace, ...extra } });
  try {
    const records = fs.readFileSync(trace, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    return { result, records, files: fs.readdirSync(path.dirname(status)).sort(), final: JSON.parse(fs.readFileSync(status, 'utf8')) };
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
const steps = (records) => records.map((r) => [r.turn, r.turnReason, r.command, r.lastExit]);

test('each command is reported started and ended with its exit code, in the files the list reads', () => {
  const { records, files, final } = run(['echo hi', 'false', '']);
  assert.deepEqual(files, [`pane-${fnv(PANE)}.json`, `pane-${fnv('22222222-2222-2222-2222-222222222222')}.json`].sort(), 'both names the agent hooks use');
  assert.deepEqual(steps(records), [
    ['idle', 'ready', '', null],
    ['working', 'command', 'echo hi', null],
    ['idle', 'done', 'echo hi', 0],
    ['working', 'command', 'false', null],
    ['idle', 'done', 'false', 1],
    ['working', 'command', 'exit', null],
    ['idle', 'exited', '', null],
  ], 'an empty line reports nothing; leaving the shell is not left as running');
  assert.equal(final.source, 'termfleet-shell');
  assert.equal(final.paneId, PANE);
  assert.ok(Number.isSafeInteger(final.updatedAt) && Math.abs(final.updatedAt - Date.now()) < 60000, 'time in milliseconds');
});

test('the first command typed on the phone runs once and is reported', () => {
  const { result, records } = run([], { TERMFLEET_SHELL_FIRST: 'echo first-ran; false' });
  assert.equal((result.stdout.match(/first-ran/g) || []).length, 2, 'shown once as typed and printed once');
  assert.deepEqual(steps(records).slice(0, 3), [
    ['idle', 'ready', '', null],
    ['working', 'command', 'echo first-ran; false', null],
    ['idle', 'done', 'echo first-ran; false', 1],
  ]);
});

// 15 Dec 2026 (plan Q.52): zoxide sets PROMPT_COMMAND="__zoxide_hook;". Joining it as-is gave
// ';;', a syntax error on every prompt, so no command was ever reported from the phone.
for (const [name, rcLine] of [
  ['a startup value ending in ";"', "foo() { :; }; PROMPT_COMMAND='foo;'"],
  ['a startup value with leading/trailing spaces and ";"', "foo() { :; }; PROMPT_COMMAND=' ; foo ; '"],
  ['a bash array of prompt commands', "foo() { :; }; bar() { :; }; PROMPT_COMMAND=(foo bar)"],
]) {
  test(`${name} keeps the shell error-free and still reports commands`, () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-shell-pc-'));
    const home = path.join(root, 'home'); fs.mkdirSync(home);
    fs.writeFileSync(path.join(home, '.bashrc'), rcLine + '\n');
    try {
      if (name.includes('array')) {
        const v = spawnSync('bash', ['-c', 'PROMPT_COMMAND=(a b); echo ${#PROMPT_COMMAND[@]}'], { encoding: 'utf8' });
        if (v.stdout.trim() !== '2') return; // older bash: arrays not supported, nothing to check
      }
      const trace = path.join(root, 'trace.jsonl'), data = path.join(root, 'data');
      const result = spawnSync('bash', ['--rcfile', RC, '-i'], { input: 'echo hi\nexit\n', encoding: 'utf8', timeout: 20000, cwd: root,
        env: { HOME: home, XDG_DATA_HOME: data, PATH: process.env.PATH, TERMFLEET_PANE_ID: PANE, TERMFLEET_SHELL_TRACE: trace } });
      assert.doesNotMatch(result.stderr, /syntax error/, 'no error on the prompt');
      const records = fs.readFileSync(trace, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      assert.deepEqual(steps(records).slice(0, 3), [
        ['idle', 'ready', '', null],
        ['working', 'command', 'echo hi', null],
        ['idle', 'done', 'echo hi', 0],
      ]);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
}

test('a command with quotes and odd characters still leaves a valid status record', () => {
  const { records } = run(['printf "%s\\n" "a\\"b" \'c\\d\'']);
  assert.equal(records[1].command, 'printf "%s\\n" "a\\"b" \'c\\d\'');
  assert.equal(records[2].lastExit, 0);
});

test('the terminal list shows a plain terminal as working on its command, then done with its exit code', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-shell-list-'));
  const before = process.env.XDG_DATA_HOME; process.env.XDG_DATA_HOME = root;
  try {
    const { reconcileLivePanes } = await import('../bridge/inventory.mjs');
    const id = 'aaaaaaaa-1111-2222-3333-444444444444', other = 'bbbbbbbb-1111-2222-3333-444444444444';
    const workspace = { groups: [], tabs: [{ id: 't', terminals: [{ id, initialCwd: root }, { id: other, initialCwd: root }] }] };
    const live = new Map([[id, { initialCwd: root }], [other, { initialCwd: root }]]);
    const dir = path.join(root, 'terminal-workspace', 'agent-status'); fs.mkdirSync(dir, { recursive: true });
    const write = (r) => fs.writeFileSync(path.join(dir, `pane-${fnv(id)}.json`), JSON.stringify({ source: 'termfleet-shell', paneId: id, cwd: root, ...r }));
    const row = () => reconcileLivePanes([], live, workspace, new Map()).find((p) => p.id === id);
    write({ turn: 'working', turnReason: 'command', command: 'npm test', lastExit: null, startedAt: 1000, updatedAt: 1000 });
    assert.deepEqual([row().provider, row().turn, row().task], ['shell', 'working', 'npm test']);
    write({ turn: 'idle', turnReason: 'done', command: 'npm test', lastExit: 2, startedAt: 1000, updatedAt: 5000 });
    assert.deepEqual([row().turn, row().turnReason, row().shellCommand], ['idle', 'done', { command: 'npm test', lastExit: 2, startedAt: 1000, endedAt: 5000 }]);
    const plain = reconcileLivePanes([], live, workspace, new Map()).find((p) => p.id === other);
    assert.deepEqual([plain.turn, plain.task, plain.shellCommand], ['idle', null, undefined], 'an ordinary shell is unchanged');
  } finally { if (before === undefined) delete process.env.XDG_DATA_HOME; else process.env.XDG_DATA_HOME = before; fs.rmSync(root, { recursive: true, force: true }); }
});

test('the launch runs bash with the installed startup file, and the typed command once inside it', async () => {
  const { installShellIntegration, shellStartCommand } = await import('../bridge/shell-status.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-shell-install-'));
  try {
    const rc = installShellIntegration({ dir });
    assert.equal(fs.readFileSync(rc, 'utf8'), fs.readFileSync(RC, 'utf8'));
    assert.equal(shellStartCommand('', rc), `if [ -r '${rc}' ]; then exec bash --rcfile '${rc}' -i; else clear; fi`);
    assert.equal(shellStartCommand("echo 'x'", rc), `if [ -r '${rc}' ]; then TERMFLEET_SHELL_FIRST='echo '\\''x'\\''' exec bash --rcfile '${rc}' -i; else echo 'x'; fi`);
    // The wrapped first command, run by a real shell, reaches the startup file unchanged.
    const out = spawnSync('bash', ['-c', shellStartCommand("echo 'quoted ok'", rc)], { input: 'exit\n', encoding: 'utf8', env: { HOME: dir, PATH: process.env.PATH }, timeout: 20000 });
    assert.match(out.stdout, /\$ echo 'quoted ok'\nquoted ok/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// Q.51 (Noam 17 Dec 2026): past the ninth command the list showed "01  echo hello": only the first digit of the history
// number was taken off the command it reports.
test('a command past the ninth is reported without any of its history number', () => {
  const { records } = run([...Array.from({ length: 11 }, () => 'true'), 'echo hello']);
  const started = records.filter((r) => r.turn === 'working').map((r) => r.command);
  assert.equal(started.at(-2), 'echo hello');
  assert.ok(started.every((c) => !/^\d|^\*/.test(c)), started.join(' | '));
});
