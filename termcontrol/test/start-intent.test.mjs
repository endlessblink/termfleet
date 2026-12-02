// TF-243: durable launch intent is evidence, never permission to retry a launch.
// Only private stores and synthetic turns; no provider, keeper, or signed owner words.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// Unix socket paths must fit even when the host redirects TMPDIR to a long cache path.
const root = fs.mkdtempSync('/tmp/tc-si-');
process.env.TC_CONFIG_DIR = path.join(root, 'config');
process.env.TC_BOT_CHECK_HOME = path.join(root, 'checks');
process.env.TC_CODEX_HOME = path.join(root, 'codex');
const { Bots } = await import('../bridge/bots.mjs');
const { moveToRecord } = await import('../bridge/chat-record.mjs');
const { record, captureMessage } = await import('../bridge/requirements.mjs');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

async function fixture(recordStore = false) {
  const home = fs.mkdtempSync(path.join(root, 'case-'));
  const make = () => {
    const bots = new Bots({ dir: path.join(home, 'bots'), checks: { home, socket: path.join(home, 'absent') },
      run: () => { throw Error('No provider may run in this fixture.'); }, fill: () => null, notify: () => {} });
    bots.requirementsDir = path.join(home, 'requirements');
    for (const destination of [bots.dir, bots.ownerWordsBase, bots.reqDir(), process.env.TC_CONFIG_DIR]) {
      const relative = path.relative(fs.realpathSync(root), path.resolve(destination));
      assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative), 'Private stores required before any owner operation.');
    }
    return bots;
  };
  const bots = make(), { bot } = bots.create({ name: 'Private intent', cwd: home, provider: 'codex', fallback: null });
  const id = bot.id, source = bots.append(id, { role: 'operator', origin: 'owner', text: 'Private synthetic source.' });
  assert.deepEqual(captureMessage({ text: source.text, msgId: source.id, source: `bot:${id}`, project: home }, { dir: bots.reqDir() }).map(row => row.id), ['R-1']);
  if (recordStore) await moveToRecord(bots.folder(id), { approved: true });
  const slot = { turnId: randomUUID(), cause: { kind: 'message', of: source.id }, requestIds: ['R-1'] };
  bots.running.set(id, slot);
  const caller = { botId: id, id, provider: 'codex', generationId: bots.read(id).generationId, issuingTurnId: slot.turnId };
  const asked = bots.askStart(caller, { provider: 'codex', task: 'display preview only', cwd: home, requestIds: ['R-1'] });
  assert.equal(asked.ok, true, asked.reason);
  const request = { version: 1, requestId: randomUUID(), provider: 'codex', model: 'fixture-model', effort: 'high',
    task: 'Read /private/fixture-task.md and carry out the instructions in it.', cwd: home, createdAt: Date.now() };
  const input = { id: asked.id, request, task: '  Exact instructions\n' + 'private detail '.repeat(200) + '\nLast instruction.\n', why: 'The original explicit model choice.' };
  const entry = (store = bots) => store.strictTaskChat(id).find(row => row.id === asked.id);
  const changeBot = patch => assert.equal(bots.write({ ...bots.read(id), ...patch }), true);
  return { bots, id, source, slot, caller, asked, request, input, entry, make, changeBot };
}

for (const recordStore of [false, true]) {
  const label = recordStore ? 'record' : 'file';
  test(`${label}: exact task and immutable native identity survive bridge reconstruction`, async () => {
    const f = await fixture(recordStore);
    assert.equal(f.entry().launchIntent, undefined, 'A display preview is not an exact task.');
    const result = f.bots.prepareStart(f.caller, f.input);
    assert.equal(result.ok, true, result.reason);
    assert.equal(result.retained, true);
    assert.equal(result.launchId, f.request.requestId);
    const saved = f.entry(f.make()).launchIntent;
    assert.equal(saved.task, f.input.task);
    assert.deepEqual(saved.request, f.request);
    assert.equal(saved.why, f.input.why);
    assert.equal(saved.authority.generationId, f.caller.generationId);
    assert.equal(saved.authority.turnId, f.caller.issuingTurnId);
    assert.deepEqual(saved.authority.requestIds, ['R-1']);
    assert.equal(saved.authority.sources[0].id, f.source.id);
    assert.equal(f.bots.prepareStart(f.caller, f.input).ok, true, 'Exact repeat is idempotent.');
    for (const patch of [{ task: 'changed' }, { why: 'changed' }, { request: { ...f.request, effort: 'low' } }, { request: { ...f.request, provider: 'claude' } }, { request: { ...f.request, version: 2 } }, { request: { ...f.request, requestId: randomUUID() } }]) {
      assert.equal(f.bots.prepareStart(f.caller, { ...f.input, ...patch }).ok, false);
      assert.deepEqual(f.entry().launchIntent, saved);
    }
    const restored = f.make();
    assert.equal(restored.prepareStart(f.caller, f.input).ok, false, 'The persisted intent does not revive original-turn authority.');
    assert.equal(restored.messages(f.id).filter(row => row.role === 'start-request' && !row.entry).length, 1);
  });

  for (const mutation of ['cancel', 'stop', 'pause', 'generation', 'provider', 'source', 'source-deleted', 'requirement', 'assignment', 'new-owner', 'question', 'caller', 'caller-receipt']) {
    test(`${label}: ${mutation} change prevents intent binding`, async () => {
      const f = await fixture(recordStore);
      if (mutation === 'cancel') f.slot.cancelled = true;
      if (mutation === 'stop') f.changeBot({ coordinationReportStopId: randomUUID() });
      if (mutation === 'pause') f.changeBot({ paused: true });
      if (mutation === 'generation') f.caller.generationId = randomUUID();
      if (mutation === 'provider') f.changeBot({ active: 'claude' });
      if (mutation === 'source') f.bots.chat(f.id).replace(f.source.id, row => ({ ...row, text: 'changed source' }));
      if (mutation === 'source-deleted') f.bots.chat(f.id).replace(f.source.id, row => ({ ...row, deleted: true }));
      if (mutation === 'requirement') record([{ e: 'status', id: 'R-1', status: 'dropped', at: Date.now() }], { dir: f.bots.reqDir() });
      if (mutation === 'assignment') record([{ e: 'assign', id: 'R-1', pane: 'other-helper', at: Date.now() }], { dir: f.bots.reqDir() });
      if (mutation === 'new-owner') f.bots.append(f.id, { role: 'operator', origin: 'owner', text: 'A newer instruction.' });
      if (mutation === 'question') f.bots.append(f.id, { role: 'bot', text: '', question: { text: 'A pending approval?', options: ['Approve', 'Decline'] } });
      if (mutation === 'caller') f.caller.issuingTurnId = randomUUID();
      if (mutation === 'caller-receipt') f.caller.callerReceiptRef = 'changed-receipt';
      const result = f.bots.prepareStart(f.caller, f.input);
      assert.equal(result.ok, false);
      assert.equal(f.entry().launchIntent, undefined);
    });
  }

  test(`${label}: legacy refusal and uncertain existing pane cannot be rebound`, async () => {
    const f = await fixture(recordStore);
    assert.equal(f.bots.settleStart(f.id, { id: f.asked.id, state: 'refused', pane: 'existing-pane', reason: 'Readback unavailable.' }), true);
    assert.equal(f.bots.prepareStart(f.caller, f.input).ok, false);
    assert.equal(f.bots.settleStart(f.id, { id: f.asked.id, state: 'asked' }), false);
    assert.equal(f.entry().launchIntent, undefined);
  });

  test(`${label}: persistence failure never confirms a launch intent`, async () => {
    const f = await fixture(recordStore), original = f.bots.chat.bind(f.bots), chat = original(f.id), sync = chat.sync;
    f.bots.chat = id => { const store = original(id); store.sync = () => { throw Error('Private injected durability failure.'); }; return store; };
    try { assert.equal(f.bots.prepareStart(f.caller, f.input).ok, false); }
    finally { f.bots.chat = original; chat.sync = sync; }
  });

  test(`${label}: a native launch identity belongs to only one start row`, async () => {
    const f = await fixture(recordStore);
    assert.equal(f.bots.prepareStart(f.caller, f.input).ok, true);
    const second = f.bots.askStart(f.caller, { provider: 'codex', task: 'another preview', requestIds: ['R-1'] });
    assert.equal(second.ok, true);
    assert.equal(f.bots.prepareStart(f.caller, { ...f.input, id: second.id }).ok, false);
  });

  test(`${label}: a protected workflow keeps its own contract without a durable launch grant`, async () => {
    const f = await fixture(recordStore);
    f.slot.ownerWorkflow = true;
    assert.equal(f.bots.prepareStart(f.caller, f.input).ok, false, 'An ordinary start cannot silently change workflow.');
    const protectedStart = f.bots.askStart(f.caller, { provider: 'codex', task: 'protected request' });
    assert.equal(protectedStart.ok, true);
    assert.deepEqual(f.bots.prepareStart(f.caller, { ...f.input, id: protectedStart.id }), { ok: true, retained: false, id: protectedStart.id, launchId: f.request.requestId });
    assert.equal(f.entry().launchIntent, undefined);
  });
}
