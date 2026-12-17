// Release proof for Q.52 and Q.51 (17 Dec 2026): a plain terminal whose startup PROMPT_COMMAND ends in ";" (zoxide)
// reported nothing from the phone, and past the ninth command the list showed "01  echo hello". Plain asserts only, so the
// fix-proof reader sees one clean assertion failure per test on the old version.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process';

const RC = path.resolve(import.meta.dirname, '../shell/termfleet.bash');
const PANE = 'terminal-33333333-3333-3333-3333-333333333333-44444444-4444-4444-4444-444444444444';

function shell(lines, rc = '') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-shell-proof-')), home = path.join(root, 'home'), trace = path.join(root, 'trace.jsonl');
  fs.mkdirSync(home); fs.writeFileSync(path.join(home, '.bashrc'), rc + '\n');
  const result = spawnSync('bash', ['--rcfile', RC, '-i'], { input: lines.map((l) => l + '\n').join('') + 'exit\n', encoding: 'utf8', timeout: 20000, cwd: root,
    env: { HOME: home, XDG_DATA_HOME: path.join(root, 'data'), PATH: process.env.PATH, TERMFLEET_PANE_ID: PANE, TERMFLEET_SHELL_TRACE: trace } });
  try {
    const records = fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
    return { stderr: result.stderr, started: records.filter((r) => r.turn === 'working').map((r) => r.command) };
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

test('a startup PROMPT_COMMAND ending in ";" gives no prompt error and the command is reported', () => {
  const { stderr, started } = shell(['echo hi'], "foo() { :; }; PROMPT_COMMAND='foo;'");
  assert.ok(!/syntax error/.test(stderr), 'no syntax error on the prompt');
  assert.ok(started.includes('echo hi'), `reported: ${started.join(' | ')}`);
});

test('a command past the ninth is reported without its history number', () => {
  const { started } = shell([...Array.from({ length: 11 }, () => 'true'), 'echo hello']);
  assert.ok(started.includes('echo hello'), `reported: ${started.join(' | ')}`);
  assert.ok(started.every((c) => !/^\d/.test(c)), `no number left: ${started.join(' | ')}`);
});
