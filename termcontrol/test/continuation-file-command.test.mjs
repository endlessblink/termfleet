import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Bots, brainCommand } from '../bridge/bots.mjs';

test('file continuation uses the exact claimed checkout and stdin, without ordinary tools or resume', t => {
  const checkout = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-file-command-'));
  t.after(() => fs.rmSync(checkout, { recursive: true, force: true }));
  const bot = { provider: 'claude', cwd: os.tmpdir(), sessions: { claude: { id: randomUUID() } } };
  const sessionId = randomUUID();
  const command = brainCommand(bot, 'Read the saved task and finish its local edit.', {
    extras: { continuationFiles: { checkout, sessionId } }, bins: { claude: '/private-fixture-claude' },
  });
  assert.equal(command.cwd, checkout);
  assert.equal(command.stdin, 'Read the saved task and finish its local edit.');
  assert.equal(command.bin, '/private-fixture-claude');
  assert.ok(command.args.includes('--restricted'));
  assert.ok(command.args.includes('--safe-mode'));
  assert.equal(command.args[command.args.indexOf('--tools') + 1], 'Read,Glob,Grep,Edit,Write');
  assert.equal(command.args[command.args.indexOf('--session-id') + 1], sessionId);
  assert.equal(command.args.includes('--resume'), false);
  assert.equal(command.args.includes('--dangerously-skip-permissions'), false);
});

test('file continuation cannot become an ordinary turn on unsupported provider or conflicting mode', () => {
  assert.throws(() => brainCommand({ provider: 'codex' }, 'task', { extras: { continuationFiles: {} } }));
  assert.throws(() => brainCommand({ provider: 'claude' }, 'task', {
    extras: { continuationFiles: {}, continuationReview: true },
  }));
});

test('a new owner message cancels file work and is durably retained without a side model or steer', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-file-owner-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let stopped = 0;
  const bots = new Bots({ dir, fill: () => null, side: () => assert.fail('no side model'), providerGate: () => {} });
  bots.ownerWordsBase = path.join(dir, 'owner');
  const { bot } = bots.create({ name: 'File owner fixture', cwd: dir });
  bots.running.set(bot.id, { kind: 'continuation-files', restrictedFileContinuation: true, stop: () => { stopped++; } });
  bots.withTags = () => assert.fail('no routing while restricted work is stopping');
  bots.drain = () => assert.fail('no ordinary turn during restricted work');
  const result = bots.send(bot.id, 'Preserve the original approval and inspect a different local file.', { owner: true });
  assert.equal(stopped, 1);
  assert.equal(result.queued, true);
  assert.equal(result.side, undefined);
  assert.ok(bots.read(bot.id).queued.some(text => text.includes('Preserve the original approval')));
  assert.deepEqual(bots.running.get(bot.id).newOwnerQueue, bots.queues.get(bot.id));
  assert.equal(fs.existsSync(path.join(bots.folder(bot.id), 'steer')), false);
});

test('new owner input cannot authorize an earlier automatic queue', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-file-mixed-owner-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bots = new Bots({ dir, fill: () => null, providerGate: () => {} });
  bots.ownerWordsBase = path.join(dir, 'owner');
  const { bot } = bots.create({ name: 'Mixed queue fixture', cwd: dir });
  const slot = { restrictedFileContinuation: true, stop() {} };
  bots.running.set(bot.id, slot);
  bots.queues.set(bot.id, ['An old automatic operation remains uncertain.']);
  bots.withTags = () => assert.fail('must retain without routing');
  const result = bots.send(bot.id, 'Inspect a separate local issue.', { owner: true });
  assert.equal(result.queued, true);
  assert.equal(slot.newOwnerQueue, null);
  assert.equal(bots.queues.get(bot.id)[0], 'An old automatic operation remains uncertain.');
});
