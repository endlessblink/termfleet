import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { restrictedAdvisoryCommand, restrictedCliConfinement,
  restrictedFileContinuationCommand, restrictedFileContinuationConfinement } from '../../scripts/lib/restricted-cli-profile.mjs';

function fixture(t) {
  const checkout = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tf-file-continuation-')));
  t.after(() => fs.rmSync(checkout, { recursive: true, force: true }));
  return { bot: { provider: 'claude', model: 'sonnet', sessions: { claude: { id: randomUUID() } } },
    work: { checkout, sessionId: randomUUID() } };
}

test('file continuation fixes tools, checkout, prompt transport and fresh session', t => {
  const { bot, work } = fixture(t), prompt = '--resume must remain prompt data';
  const command = restrictedFileContinuationCommand(bot, prompt, work);
  const arg = flag => command.args[command.args.indexOf(flag) + 1];
  assert.equal(command.cwd, work.checkout);
  assert.equal(command.stdin, prompt);
  assert.equal(command.args.includes('-p'), true);
  assert.equal(command.args.includes(prompt), false);
  assert.equal(arg('--tools'), 'Read,Glob,Grep,Edit,Write');
  assert.equal(arg('--permission-mode'), 'acceptEdits');
  assert.equal(arg('--permission-prompts'), 'none');
  assert.equal(arg('--session-id'), work.sessionId);
  assert.equal(arg('--mcp-config'), '{"mcpServers":{}}');
  assert.equal(arg('--setting-sources'), '');
  assert.equal(arg('--model'), bot.model);
  for (const flag of ['--safe-mode', '--restricted', '--strict-mcp-config', '--disable-slash-commands', '--no-chrome', '--no-session-persistence']) assert.ok(command.args.includes(flag));
  for (const flag of ['--resume', '--continue', '--add-dir', '--allowedTools', '--dangerously-skip-permissions', '--plugin-dir', '--plugin-url']) assert.equal(command.args.includes(flag), false);
  assert.equal(restrictedFileContinuationConfinement('claude').executionAuthorized, false);
});

test('file continuation refuses provider fallback', t => {
  const { bot, work } = fixture(t);
  for (const provider of ['codex', 'opencode', undefined]) {
    assert.equal(restrictedFileContinuationConfinement(provider).supported, false);
    assert.throws(() => restrictedFileContinuationCommand({ ...bot, provider }, 'Continue', work), /provider_unavailable/);
  }
});

test('file continuation rejects unsafe and ambiguous descriptor inputs', t => {
  const { bot, work } = fixture(t);
  fs.symlinkSync(work.checkout, work.checkout + '-link');
  t.after(() => fs.unlinkSync(work.checkout + '-link'));
  fs.writeFileSync(path.join(work.checkout, 'file'), 'ordinary file');
  for (const changed of [null, { ...work, tools: ['Bash'] }, { ...work, cwd: work.checkout },
    { ...work, sessionId: bot.sessions.claude.id }, { ...work, sessionId: 'not-a-session' },
    { ...work, checkout: work.checkout + '-link' }, { ...work, checkout: work.checkout + '/..' },
    { ...work, checkout: path.join(work.checkout, 'file') }, { ...work, checkout: '/' },
    { ...work, checkout: 'relative' }, { ...work, checkout: work.checkout + '\n' },
    { ...work, checkout: path.join(work.checkout, 'missing') }]) {
    assert.throws(() => restrictedFileContinuationCommand(bot, 'Continue', changed), /binding_invalid/);
  }
  assert.throws(() => restrictedFileContinuationCommand(bot, '', work), /binding_invalid/);
});

test('advisory profile retains tools-none and its original session contract', t => {
  const { bot } = fixture(t);
  const command = restrictedAdvisoryCommand(bot, 'Read only');
  assert.equal(command.args[command.args.indexOf('--tools') + 1], '');
  assert.equal(command.args[command.args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.equal(command.args[command.args.indexOf('--session-id') + 1], bot.sessions.claude.id);
  assert.equal(command.args.includes('acceptEdits'), false);
  assert.equal(restrictedCliConfinement('claude').profile, 'advisory-tools-none-v1');
  assert.equal(restrictedCliConfinement('codex').supported, false);
});

test('installed Claude accepts arguments in help-only preflight without a model turn', { timeout: 15000 }, t => {
  const { bot, work } = fixture(t);
  // An unusable earlier PATH symlink must not conceal a later installed CLI.
  let installed;
  for (const directory of (process.env.PATH || '').split(path.delimiter)) {
    try {
      const candidate = fs.realpathSync(path.join(directory, 'claude'));
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) { installed = candidate; break; }
    } catch { /* Missing/broken installation; inspect the next PATH entry. */ }
  }
  if (!installed) return t.skip('Claude CLI is not installed');
  const command = restrictedFileContinuationCommand(bot, 'Do not run', work, { claude: installed });
  // --help exits during parsing; no prompt enters stdin. This checks parser
  // compatibility only and does not prove runtime file enforcement.
  const result = spawnSync(command.bin, [...command.args, '--help'], { cwd: command.cwd,
    encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.error?.code === 'ENOENT') return t.skip('Claude CLI is not installed');
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--restricted/);
  assert.match(result.stdout, /--permission-prompts/);
  assert.match(result.stdout, /confines the file/);
  assert.equal(fs.readdirSync(work.checkout).length, 0);
});
