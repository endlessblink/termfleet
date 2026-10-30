import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { captureMessage, loadLedger, record } from '../bridge/requirements.mjs';
import { handleBotRequirementsCommand, loadStrictRequirementsSnapshot, loadStrictRequirementsLedger } from '../bridge/bot-requirements-command.mjs';
import { runAsksCommand, hook, cli, statusFromItems } from '../../scripts/termfleet-asks.mjs';
import { writeRequirementsAdvisory } from '../../scripts/lib/requirements-advisory.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'requirements-command-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const id = 'abcdefabcdef', generationId = 'generation', issuingTurnId = 'turn';
  const bot = { id, generationId, inflight: { issuingTurnId } };
  const bots = { read: (key) => key === id ? bot : null, reqDir: () => dir, folder: () => dir };
  const caller = { botId: id, generationId, issuingTurnId };
  const [item] = captureMessage({ text: 'Explain the confirmed storage failure', source: `bot:${id}`, project: 'termfleet' }, { dir });
  const args = ['answered', item.id, 'The confirmed storage failure was explained with its evidence.'];
  return { dir, id, bot, bots, caller, item, args };
}

test('partial open parts use canonical whitespace in host readback, duplicate and client receipt', async t => {
  const f = fixture(t), args = ['partial', f.item.id, 'Local edit remains.', '--open', ' finish  local\nverification ; \t ; second\tpart '];
  const call = () => handleBotRequirementsCommand({ caller: f.caller, body: { args }, bots: f.bots });
  const result = call();
  assert.equal(result.status, 200); assert.deepEqual(result.body.item.open, ['finish local verification', 'second part']);
  const before = fs.readFileSync(path.join(f.dir, 'ledger.jsonl'));
  assert.equal(call().body.duplicate, true); assert.deepEqual(fs.readFileSync(path.join(f.dir, 'ledger.jsonl')), before);
  const { botRequirementsCommand } = await import('../../scripts/lib/requirements-command-client.mjs');
  const received = await botRequirementsCommand(args, { TERMFLEET_BOT_ID: f.id, TERMFLEET_BOT_CALLER_TOKEN: 'a'.repeat(64), TERMFLEET_BOT_BRIDGE_URL: 'http://127.0.0.1:7810' },
    { fetch: async () => ({ ok: true, json: async () => result.body }) });
  assert.equal(received.ok, true); assert.equal(fs.existsSync(path.join(f.dir, '.requirements-write-advisory.json')), false);
});

for (const defect of ['orphan', 'duplicate-capture', 'status-open', 'assign-pane', 'topic-array', 'invalid-time']) test(`strict snapshot refuses ${defect} before mutating a valid item`, t => {
  const f = fixture(t), file = path.join(f.dir, 'ledger.jsonl');
  const row = {
    orphan: { e: 'status', id: 'R-999999', status: 'waiting', note: 'No prior capture', at: 1 },
    'duplicate-capture': { e: 'capture', id: f.item.id, source: `bot:${f.id}`, words: 'Replacement capture', at: 2 },
    'status-open': { e: 'status', id: f.item.id, status: 'partial', open: 'wrong array', at: 3 },
    'assign-pane': { e: 'assign', id: f.item.id, at: 4 },
    'topic-array': { e: 'topic', id: f.item.id, topics: 'wrong array', at: 5 },
    'invalid-time': { e: 'status', id: f.item.id, status: 'waiting', at: 'wrong time' },
  }[defect];
  fs.appendFileSync(file, JSON.stringify(row) + '\n');
  const before = fs.readFileSync(file);
  const result = handleBotRequirementsCommand({ caller: f.caller, body: { args: f.args }, bots: f.bots });
  assert.equal(result.status, 503); assert.equal(result.body.storageCode, 'requirements_ledger_invalid');
  assert.equal(result.body.outcome, 'not_written'); assert.deepEqual(fs.readFileSync(file), before);
});

test('strict snapshot retains valid canonical event families and legacy optional assignment fields', t => {
  const f = fixture(t), id = f.item.id;
  const rows = [{ e: 'topic', id, topics: ['fixture'] },
    { e: 'topic-meta', topic: 'fixture', visual: false }, { e: 'topic-alias', topic: 'fixture', aliases: ['fixture-alias'] },
    { e: 'assign', id, pane: 'legacy-pane' }, { e: 'assign', id, pane: 'current-pane', delivery: 'delivery-a', by: null },
    { e: 'status', id, status: 'partial', note: 'Local work remains.', open: ['Check the saved file.'], evidence: null },
    { e: 'testing-handoff', id, link: 'https://example.invalid/fixture', tryText: 'Read the saved result' },
    { e: 'reverify', id, evidence: 'Saved fixture was checked.', forId: null }, { e: 'unlock', id },
    { e: 'unfinished-stop', id, pane: 'current-pane', session: 'session-a', key: 'key-a', assignmentDigest: 'assignment-a', dispositionDigest: 'disposition-a', disposition: 'unresolved' },
    { e: 'escalated', source: `bot:${f.id}`, reason: 'Fixture blocker remains.' }];
  record(rows, { dir: f.dir });
  const snapshot = loadStrictRequirementsSnapshot(f.dir), item = snapshot.ledger.items.get(id);
  assert.equal(item.status, 'partial'); assert.equal(item.assigned.length, 2); assert.equal(item.testing.tryText, 'Read the saved result');
  assert.equal(snapshot.ledger.stopObligations.length, 1); assert.equal(snapshot.ledger.escalations.length, 1);
  assert.equal(snapshot.sha256, createHash('sha256').update(fs.readFileSync(path.join(f.dir, 'ledger.jsonl'))).digest('hex'));
});

test('known legacy archive quarantines prior captures, never retires work, and admits only exact later IDs', t => {
  const f = fixture(t), file = path.join(f.dir, 'ledger.jsonl');
  record([{ e: 'status', id: f.item.id, status: 'partial', open: ['Original duty remains.'] }], { dir: f.dir });
  const archive = { v: 1, at: Date.now(), recordedAt: Date.now(), e: 'archive-stale', before: 1, keepIds: [f.item.id], note: 'Historical unsupported retirement.', by: 'legacy-fixture' };
  fs.appendFileSync(file, JSON.stringify(archive) + '\n');
  const [later] = captureMessage({ text: 'Explain the later independent fixture request', at: 1, source: `bot:${f.id}`, project: 'fixture' }, { dir: f.dir });
  const snapshot = loadStrictRequirementsSnapshot(f.dir);
  assert.deepEqual(snapshot.quarantine.requestIds, [f.item.id]);
  assert.equal(snapshot.quarantine.events[0].sha256, createHash('sha256').update(JSON.stringify(archive)).digest('hex'));
  assert.equal(snapshot.ledger.items.get(f.item.id).status, 'partial');
  assert.deepEqual(snapshot.ledger.items.get(f.item.id).open, ['Original duty remains.']);
  assert.throws(() => loadStrictRequirementsLedger(f.dir), error => error.code === 'requirements_authority_quarantined');
  assert.throws(() => loadStrictRequirementsLedger(f.dir, { requestedIds: [f.item.id] }), error => error.code === 'requirements_authority_quarantined');
  assert.equal(loadStrictRequirementsLedger(f.dir, { requestedIds: [later.id] }).items.get(later.id).status, 'new');
  for (const args of [['show', f.item.id], ['topic', `${f.item.id},${later.id}`, 'fixture'], f.args]) {
    const before = fs.readFileSync(file), result = handleBotRequirementsCommand({ caller: f.caller, body: { args }, bots: f.bots });
    assert.equal(result.status, 409); assert.equal(result.body.code, 'requirements_authority_quarantined');
    assert.equal(result.body.outcome, 'not_written'); assert.deepEqual(fs.readFileSync(file), before);
  }
  const result = handleBotRequirementsCommand({ caller: f.caller, body: { args: ['answered', later.id, 'The later independent request was answered concretely.'] }, bots: f.bots });
  assert.equal(result.status, 200); assert.equal(result.body.item.status, 'answered');
  fs.appendFileSync(file, JSON.stringify(archive) + '\n');
  assert.throws(() => loadStrictRequirementsLedger(f.dir, { requestedIds: [later.id] }), error => error.code === 'requirements_authority_quarantined');
  // Every other unknown authority remains a global failure, even for later IDs.
  fs.appendFileSync(file, JSON.stringify({ e: 'unknown-authority', at: Date.now() }) + '\n');
  assert.throws(() => loadStrictRequirementsLedger(f.dir, { requestedIds: [later.id] }), error => error.code === 'requirements_ledger_invalid');
});

test('an explicit strict reader scope must contain every requested ID', t => {
  const f = fixture(t);
  assert.throws(() => loadStrictRequirementsLedger(f.dir, { requestedIds: [f.item.id, 'R-999999'] }), error => error.code === 'requirements_scope_missing');
  assert.throws(() => loadStrictRequirementsLedger(f.dir, { requestedIds: ['R-999999'] }), error => error.code === 'requirements_scope_missing');
  assert.equal(handleBotRequirementsCommand({ caller: f.caller, body: { args: ['show', 'R-999999'] }, bots: f.bots }).status, 403);
});

for (const defect of ['extra', 'version', 'ids', 'timestamp']) test(`malformed legacy archive ${defect} cannot become scoped clearance`, t => {
  const f = fixture(t), file = path.join(f.dir, 'ledger.jsonl');
  const archive = { v: 1, at: 2, recordedAt: 2, e: 'archive-stale', before: 1, keepIds: [], note: 'Unsupported retirement.', by: 'legacy-fixture' };
  if (defect === 'extra') archive.authorizationGranted = true;
  if (defect === 'version') archive.v = 99;
  if (defect === 'ids') archive.keepIds = ['not-an-id'];
  if (defect === 'timestamp') archive.before = 'wrong-type';
  fs.appendFileSync(file, JSON.stringify(archive) + '\n');
  assert.throws(() => loadStrictRequirementsSnapshot(f.dir), error => error.code === 'requirements_ledger_invalid');
});

test('guarded canonical record refuses a concurrent owner disposition revision before append', t => {
  const f = fixture(t), file = path.join(f.dir, 'ledger.jsonl');
  const expectedLedgerSha256 = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  record([{ e: 'status', id: f.item.id, status: 'waiting', note: 'New owner approval remains required.' }], { dir: f.dir });
  const before = fs.readFileSync(file);
  assert.throws(() => record([{ e: 'status', id: f.item.id, status: 'answered', note: 'Outdated worker result.' }],
    { dir: f.dir, expectedLedgerSha256, fsync: true }), error => error.code === 'requirements_ledger_changed');
  assert.deepEqual(fs.readFileSync(file), before);
  assert.equal(loadLedger({ dir: f.dir }).items.get(f.item.id).status, 'waiting');
  assert.equal(fs.existsSync(path.join(f.dir, '.lock')), false);
});

test('host command cannot overwrite a competing canonical writer between preflight and lock', t => {
  const f = fixture(t), mkdir = fs.mkdirSync;
  let competingWrite = false;
  fs.mkdirSync = (target, ...args) => {
    if (!competingWrite && target === path.join(f.dir, '.lock')) {
      competingWrite = true;
      record([{ e: 'status', id: f.item.id, status: 'waiting', note: 'New owner approval remains required.' }], { dir: f.dir });
    }
    return mkdir(target, ...args);
  };
  let result;
  try { result = handleBotRequirementsCommand({ caller: f.caller, body: { args: f.args }, bots: f.bots }); }
  finally { fs.mkdirSync = mkdir; }
  assert.equal(competingWrite, true); assert.equal(result.status, 409);
  assert.equal(result.body.code, 'requirements_ledger_changed'); assert.equal(result.body.outcome, 'not_written');
  assert.match(result.body.message, /do not retry automatically/i);
  const item = loadLedger({ dir: f.dir }).items.get(f.item.id);
  assert.equal(item.status, 'waiting'); assert.equal(item.note, 'New owner approval remains required.');
});

test('guarded host mutation fsyncs before releasing its canonical lock', t => {
  const f = fixture(t), sync = fs.fsyncSync;
  let calls = 0;
  fs.fsyncSync = fd => { calls++; assert.equal(fs.existsSync(path.join(f.dir, '.lock')), true); return sync(fd); };
  let result;
  try { result = handleBotRequirementsCommand({ caller: f.caller, body: { args: f.args }, bots: f.bots }); }
  finally { fs.fsyncSync = sync; }
  assert.equal(result.status, 200); assert.equal(calls, 2);
  assert.equal(fs.existsSync(path.join(f.dir, '.lock')), false);
});

test('fsync failure after append reports unconfirmed without claiming a prewrite refusal', t => {
  const f = fixture(t), sync = fs.fsyncSync;
  fs.fsyncSync = () => { throw Object.assign(Error('Synthetic private storage failure'), { code: 'EIO' }); };
  let result;
  try { result = handleBotRequirementsCommand({ caller: f.caller, body: { args: f.args }, bots: f.bots }); }
  finally { fs.fsyncSync = sync; }
  assert.equal(result.status, 503); assert.equal(result.body.outcome, 'unconfirmed'); assert.equal(result.body.storageCode, 'EIO');
  assert.equal(loadLedger({ dir: f.dir }).items.get(f.item.id).status, 'answered');
  assert.equal(fs.existsSync(path.join(f.dir, '.lock')), false);
});

test('bot command persists through canonical locking and returns exact readback; duplicate does not append', (t) => {
  const f = fixture(t);
  const call = (args = f.args) => handleBotRequirementsCommand({ caller: f.caller, body: { args }, bots: f.bots });
  const result = call();
  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(result.body.item.id, f.item.id);
  assert.equal(result.body.item.status, 'answered');
  assert.equal(loadLedger({ dir: f.dir }).items.get(f.item.id).status, 'answered');
  const ledger = path.join(f.dir, 'ledger.jsonl');
  const before = fs.readFileSync(ledger, 'utf8');
  assert.equal(call().body.duplicate, true);
  assert.equal(fs.readFileSync(ledger, 'utf8'), before);
  assert.equal(fs.existsSync(path.join(f.dir, '.lock')), false);
  assert.equal(call(['show', f.item.id]).body.item.status, 'answered');
  const context = hook({ hook_event_name: 'UserPromptSubmit', prompt: '', transcript_path: '/synthetic' }, {
    readLines: () => [], env: { TERMFLEET_REQ_DIR: f.dir, TERMFLEET_BOT_ID: f.id },
  });
  assert.doesNotMatch(JSON.stringify(context), /new.*Explain the confirmed storage failure/);
  assert.equal(hook({ hook_event_name: 'Stop', last_assistant_message: 'The explanation was delivered.' }, {
    readLines: () => [], env: { TERMFLEET_REQ_DIR: f.dir, TERMFLEET_BOT_ID: f.id },
  }), null);
});

test('host refuses stale caller, foreign items, extra authority and legacy numbering', (t) => {
  const f = fixture(t);
  const [other] = captureMessage({ text: 'Another bot request', source: 'bot:111111111111', project: 'termfleet' }, { dir: f.dir });
  for (const caller of [null, { ...f.caller, generationId: undefined }, { ...f.caller, issuingTurnId: 'stale' }]) {
    assert.equal(handleBotRequirementsCommand({ caller, body: { args: f.args }, bots: f.bots }).status, 403);
  }
  for (const args of [['answered', other.id, f.args[2]], ['answered', '1', f.args[2]], ['lock', f.item.id, 'anything'], [...f.args, '--dir', '/elsewhere']]) {
    assert.notEqual(handleBotRequirementsCommand({ caller: f.caller, body: { args }, bots: f.bots }).status, 200);
  }
  assert.equal(handleBotRequirementsCommand({ caller: f.caller, body: { args: f.args, dir: '/elsewhere' }, bots: f.bots }).status, 400);
  assert.equal(loadLedger({ dir: f.dir }).items.get(other.id).status, 'new');
});

test('denied lock write remains open, no fallback, and next Stop does not demand a retry', async (t) => {
  const f = fixture(t);
  const mkdir = fs.mkdirSync;
  t.mock.method(fs, 'mkdirSync', (file, ...args) => {
    if (file === path.join(f.dir, '.lock')) throw Object.assign(new Error('Denied lock creation'), { code: 'EROFS', syscall: 'mkdir', path: file });
    return mkdir(file, ...args);
  });
  const result = handleBotRequirementsCommand({ caller: f.caller, body: { args: f.args }, bots: f.bots });
  t.mock.restoreAll();
  assert.equal(result.status, 503);
  assert.equal(result.body.code, 'requirements_write_unavailable');
  assert.equal(result.body.storageCode, 'EROFS');
  assert.equal(result.body.ok, false);
  let calls = 0;
  const env = { TERMFLEET_BOT_ID: f.id, TERMFLEET_BOT_CALLER_TOKEN: 'a'.repeat(64), TERMFLEET_REQ_DIR: f.dir,
    TERMFLEET_BOT_GENERATION_ID: f.caller.generationId, TERMFLEET_BOT_TURN_ID: f.caller.issuingTurnId,
    TERMFLEET_REQUIREMENTS_ADVISORY: path.join(f.dir, '.requirements-write-advisory.json') };
  const command = await runAsksCommand(f.args, env, { fetch: async () => { calls++; return { ok: false, json: async () => result.body }; } });
  assert.equal(command.ok, false);
  assert.equal(calls, 1);
  assert.equal(loadLedger({ dir: f.dir }).items.get(f.item.id).status, 'new');
  assert.equal(cli(['done', '1', 'An attempted legacy mark'], env).ok, false);
  assert.equal(statusFromItems({ status: 'done' }, [loadLedger({ dir: f.dir }).items.get(f.item.id)]), 'open');
  // Transport is mocked above; the hook fixture has no actual caller receipt.
  delete env.TERMFLEET_BOT_CALLER_TOKEN;
  const lines = [];
  const first = hook({ hook_event_name: 'Stop', transcript_path: '/synthetic', last_assistant_message: 'The answer was delivered; its request status could not be saved.' }, { readLines: () => lines, env });
  assert.match(first.reason, /report the storage blocker once/);
  for (const active of [false, true]) assert.equal(hook({ hook_event_name: 'Stop', transcript_path: '/synthetic', stop_hook_active: active,
    last_assistant_message: 'The answer was delivered; its request status could not be saved.' }, { readLines: () => lines, env }), null);
  const promise = hook({ hook_event_name: 'Stop', transcript_path: '/synthetic', last_assistant_message: 'Next I will check the running product.' }, { readLines: () => lines, env });
  assert.match(promise.reason, /promised/);
  const stale = hook({ hook_event_name: 'Stop', transcript_path: '/synthetic', last_assistant_message: 'The explanation was delivered.' }, {
    readLines: () => lines, env: { ...env, TERMFLEET_BOT_TURN_ID: 'another-turn' },
  });
  assert.match(stale.reason, /nobody has taken/);
  captureMessage({ text: 'Perform the remaining independent work', source: `bot:${f.id}`, project: 'termfleet', msgId: 'unrelated-new' }, { dir: f.dir });
  const other = hook({ hook_event_name: 'Stop', transcript_path: '/synthetic', last_assistant_message: 'The explanation was delivered.' }, { readLines: () => lines, env });
  assert.match(other.reason, /nobody has taken/);
});

test('bot CLI sends token only to fixed loopback, rejects missing identity, and never retries denied transport', async (t) => {
  const f = fixture(t);
  let calls = 0;
  const fetch = async (url, options) => {
    calls++;
    assert.equal(url, 'http://127.0.0.1:7810/api/bot/requirements/command');
    assert.equal(options.headers['X-Termfleet-Bot-Caller'], 'a'.repeat(64));
    assert.deepEqual(JSON.parse(options.body), { args: f.args });
    throw Error('offline');
  };
  const env = { TERMFLEET_BOT_ID: f.id, TERMFLEET_BOT_CALLER_TOKEN: 'a'.repeat(64), TERMFLEET_REQ_DIR: f.dir };
  const result = await runAsksCommand(f.args, env, { fetch });
  assert.equal(result.ok, false); assert.equal(calls, 1);
  assert.match(result.message, /requirements_write_unavailable/);
  assert.doesNotMatch(result.message, /aaaa|offline/);
  assert.equal((await runAsksCommand(f.args, { TERMFLEET_BOT_ID: f.id }, { fetch })).ok, false);
  assert.equal(calls, 1);
  assert.equal(loadLedger({ dir: f.dir }).items.get(f.item.id).status, 'new');
  for (const base of ['https://127.0.0.1:7810', 'http://example.test:7810', 'http://127.0.0.1:7810/elsewhere', 'http://user@127.0.0.1:7810']) {
    assert.equal((await runAsksCommand(f.args, { ...env, TERMFLEET_BOT_BRIDGE_URL: base }, { fetch })).ok, false);
  }
  assert.equal(calls, 1);
});

test('core status and topic commands retain canonical delivery and ownership guards', async (t) => {
  const f = fixture(t), call = args => handleBotRequirementsCommand({ caller: f.caller, body: { args }, bots: f.bots });
  assert.equal(call(['done', f.item.id]).body.code, 'requirements_mark_invalid');
  assert.equal(call(['ready', f.item.id, '--evidence', 'Unlinked unsupported delivery']).body.code, 'requirements_mark_invalid');
  assert.equal(call(['ready', f.item.id, '--try', 'Open result', '--expected', 'Works', '--artifact', 'file:///nope', '--evidence', 'file:///nope']).body.code, 'requirements_mark_invalid');
  const proof = path.join(f.dir, 'proof.txt'); fs.writeFileSync(proof, 'Synthetic test evidence');
  assert.equal(call(['done', f.item.id, '--evidence', `Synthetic local check passed: ${proof}`]).status, 200);
  assert.equal(call(['topic', f.item.id, 'storage-recovery']).status, 200);
  assert.ok(loadLedger({ dir: f.dir }).items.get(f.item.id).topics.includes('storage-recovery'));
  record([{ e: 'topic-meta', topic: 'storage-recovery', visual: true }], { dir: f.dir });
  assert.equal(call(['done', f.item.id, '--evidence', `Synthetic local check passed: ${proof}`]).body.code, 'requirements_mark_invalid');
  const serverFile = path.join(f.dir, 'fixture-server.mjs');
  fs.writeFileSync(serverFile, "import http from 'node:http'; const s=http.createServer((q,r)=>r.end('<html><body>Available synthetic result</body></html>')); s.listen(0,'127.0.0.1',()=>console.log(s.address().port));");
  const server = spawn(process.execPath, [serverFile], { stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => server.kill());
  const port = String((await once(server.stdout, 'data'))[0]).trim();
  const artifact = `http://127.0.0.1:${port}/`;
  const readyArgs = ['ready', f.item.id, '--try', 'Open the synthetic result', '--expected', 'Available result appears',
    '--artifact', artifact, '--test-kind', 'experience', '--evidence', `Synthetic delivery verified at ${artifact}`];
  const ready = call(readyArgs);
  assert.equal(ready.status, 200, ready.body.message);
  assert.equal(loadLedger({ dir: f.dir }).items.get(f.item.id).testing.expected, 'Available result appears');
  assert.equal(call(readyArgs).body.duplicate, true);
  assert.equal(call(['context', f.item.id, 'Context only after owner clarification']).status, 200);
  assert.equal(call(['dropped', f.item.id, 'Owner explicitly replaced this request']).status, 200);
  assert.equal(call(['lock', f.item.id]).body.code, 'requirements_command_unsupported');
  assert.equal(call(['topic', f.item.id, 'new-name', '--visual', 'false']).body.code, 'requirements_command_unsupported');
  const [foreign] = captureMessage({ text: 'Foreign bot task', source: 'bot:111111111111', project: 'termfleet' }, { dir: f.dir });
  assert.equal(call(['topic', `${f.item.id},${foreign.id}`, 'foreign-topic']).status, 403);
  assert.ok(!loadLedger({ dir: f.dir }).items.get(f.item.id).topics.includes('foreign-topic'));
});

test('strict canonical preflight refuses unreadable or truncated rows without pretending items are absent', (t) => {
  const f = fixture(t), file = path.join(f.dir, 'ledger.jsonl');
  fs.appendFileSync(file, '{"e":"status"');
  const before = fs.readFileSync(file);
  const result = handleBotRequirementsCommand({ caller: f.caller, body: { args: f.args }, bots: f.bots });
  assert.equal(result.status, 503);
  assert.equal(result.body.storageCode, 'requirements_ledger_invalid');
  assert.equal(result.body.outcome, 'not_written');
  assert.deepEqual(fs.readFileSync(file), before);
});

test('client rejects fabricated success receipts and preserves uncertainty after response loss', async (t) => {
  const f = fixture(t), env = { TERMFLEET_BOT_ID: f.id, TERMFLEET_BOT_CALLER_TOKEN: 'a'.repeat(64) };
  for (const fake of [{ ok: true, message: 'Marked' }, { ok: true, message: 'Marked', item: { id: 'R-999', status: 'answered' } }]) {
    const result = await runAsksCommand(f.args, env, { fetch: async () => ({ ok: true, json: async () => fake }) });
    assert.equal(result.ok, false); assert.equal(result.outcome, 'unconfirmed');
  }
  const result = await runAsksCommand(f.args, env, { fetch: async () => {
    handleBotRequirementsCommand({ caller: f.caller, body: { args: f.args }, bots: f.bots });
    throw Error('Response was lost after committing');
  } });
  assert.equal(result.outcome, 'unconfirmed');
  assert.doesNotMatch(result.message, /not saved|remains unresolved/);
  assert.equal(loadLedger({ dir: f.dir }).items.get(f.item.id).status, 'answered');
  assert.equal((await runAsksCommand(['show', f.item.id], { ...env, TERMFLEET_REQ_DIR: f.dir })).ok, false, 'a fabricated caller cannot turn uncertain delivery into authenticated readback');
});

test('authenticated client accepts exact own show receipts without a mutation timestamp', async t => {
  const f = fixture(t);
  const { botRequirementsCommand } = await import('../../scripts/lib/requirements-command-client.mjs');
  const env = { TERMFLEET_BOT_ID: f.id, TERMFLEET_BOT_CALLER_TOKEN: 'a'.repeat(64) };
  const args = ['show', f.item.id];
  const before = fs.readFileSync(path.join(f.dir, 'ledger.jsonl'));
  const shown = handleBotRequirementsCommand({ caller: f.caller, body: { args }, bots: f.bots });
  assert.equal(shown.status, 200); assert.equal(shown.body.item.status, 'new');
  assert.equal(shown.body.item.statusRecordedAt, null);
  const request = body => botRequirementsCommand(args, env, { fetch: async () => ({ ok: true, json: async () => body }) });
  assert.equal((await request(shown.body)).ok, true);
  const missingTimestamp = structuredClone(shown.body); delete missingTimestamp.item.statusRecordedAt;
  assert.equal((await request(missingTimestamp)).ok, true);
  for (const patch of [
    { source: 'bot:111111111111' }, { id: 'R-999999' }, { status: 'show' },
    { status: 'invented' }, { note: null }, { open: 'unfinished' }, { open: [null] },
    { evidence: [null] }, { topics: [123] }, { statusRecordedAt: 'yesterday' },
  ]) {
    const rejected = await request({ ...shown.body, item: { ...shown.body.item, ...patch } });
    assert.equal(rejected.ok, false); assert.equal(rejected.outcome, 'unconfirmed');
  }
  assert.equal((await botRequirementsCommand([...args, 'unexpected'], env,
    { fetch: async () => ({ ok: true, json: async () => shown.body }) })).ok, false);
  assert.deepEqual(fs.readFileSync(path.join(f.dir, 'ledger.jsonl')), before);
});

test('reported storage failures never suppress partial duties on another failed item', (t) => {
  const f = fixture(t);
  const [second] = captureMessage({ text: 'Preserve this other obligation', source: `bot:${f.id}`, project: 'termfleet', msgId: 'second' }, { dir: f.dir });
  record([{ e: 'status', id: f.item.id, status: 'partial', note: 'Unfinished work remains', open: ['Verify the running result'] }], { dir: f.dir });
  const file = path.join(f.dir, '.requirements-write-advisory.json');
  writeRequirementsAdvisory(file, { botId: f.id, generationId: f.caller.generationId, turnId: f.caller.issuingTurnId,
    code: 'requirements_write_unavailable', outcome: 'not_written', ids: [f.item.id, second.id], reported: true });
  const result = hook({ hook_event_name: 'Stop', transcript_path: '/synthetic', last_assistant_message: 'The answer was delivered.' }, {
    readLines: () => [], env: { TERMFLEET_REQ_DIR: f.dir, TERMFLEET_BOT_ID: f.id, TERMFLEET_BOT_GENERATION_ID: f.caller.generationId,
      TERMFLEET_BOT_TURN_ID: f.caller.issuingTurnId, TERMFLEET_REQUIREMENTS_ADVISORY: file },
  });
  assert.match(result.reason, /nobody has taken/);
});
