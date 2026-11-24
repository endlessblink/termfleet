import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { report, newId } from '../report.mjs';
import { call } from '../client.mjs';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'termcontrol-core-'));
  const conversation = newId();
  const sources = ['owner','bot','agent','importer'].map(role => ({ id: newId(), conversation, run: newId(), sender: role, role, token: newId() }));
  const other = { ...sources[2], id: newId(), conversation: newId(), run: newId(), token: newId() };
  sources.push(other);
  writeFileSync(join(directory, 'config.json'), JSON.stringify({ sources }), { mode: 0o600 });
  const fake = join(directory, 'fake-bin'); mkdirSync(fake);
  for (const name of ['claude','codex']) writeFileSync(join(fake, name), '#!/bin/sh\necho "REAL AI FORBIDDEN" >&2\nexit 99\n', { mode: 0o700 });
  let child, pid, logs = '';
  const start = async () => {
    child = spawn(process.execPath, [new URL('../service.mjs', import.meta.url).pathname, directory], {
      env: { ...process.env, PATH: `${fake}:${process.env.PATH}`, TC_CLAUDE_BIN: join(fake,'claude'), TC_CODEX_BIN: join(fake,'codex') }, stdio: ['ignore','pipe','pipe'] });
    child.stdout.on('data', part => { logs += part; const ready = part.toString().match(/"pid":(\d+)/); if (ready) pid = Number(ready[1]); });
    child.stderr.on('data', part => { logs += part; });
    for (let i = 0; i < 1000; i++) {
      try { if ((await call(directory, sources[0].token, 'GET', '/view')).status === 200) return; } catch {}
      if (child.exitCode !== null) throw new Error(logs);
      await delay(10);
    }
    throw new Error(`core not ready: ${logs}`);
  };
  const stop = async (crash = false) => {
    if (!child || child.exitCode !== null) return;
    const exited = once(child, 'exit');
    if (crash) process.kill(pid, 'SIGKILL'); else child.kill('SIGTERM');
    await exited;
  };
  t.after(async () => { await stop(); rmSync(directory, { recursive: true, force: true }); });
  await start();
  const sequences = new Map();
  const envelope = (role, action, payload = {}, options = {}) => {
    const source = typeof role === 'object' ? role : sources.find(s => s.role === role);
    const sequence = (sequences.get(source.id) ?? 0) + 1; sequences.set(source.id, sequence);
    return { protocol: 1, id: newId(), source: source.id, token: source.token, conversation: source.conversation,
      run: source.run, sequence, created: new Date().toISOString(), action, payload, expected: null, ...options };
  };
  const submit = e => call(directory, e.token, 'POST', '/entries', e);
  const view = async () => (await call(directory, sources[0].token, 'GET', '/view')).body;
  const target = async id => {
    const entry = (await view()).entries.find(e => e.id === id);
    return { relatesTo: id, expected: { state: entry.state, revision: entry.state_revision } };
  };
  const add = async (role, action, payload = {}, options = {}) => {
    const e = envelope(role, action, payload, options); const r = await submit(e);
    assert.equal(r.status, 200, JSON.stringify(r)); return e;
  };
  return { directory, sources, envelope, submit, view, target, add, stop, start, logs: () => logs };
}

test('correction appends dismissal without rewriting question or answer', async t => {
  const f = await fixture(t); const q = await f.add('owner','question',{ text: 'Exact words עברית' });
  const a = await f.add('owner','answer',{ text: 'yes' }, await f.target(q.id));
  await f.add('owner','dismiss',{ reason:'later dismissed' }, await f.target(q.id));
  const v = await f.view(); assert.equal(v.entries.length, 3);
  assert.equal(v.entries.find(e => e.id === q.id).payload.text,'Exact words עברית');
  assert.equal(v.entries.find(e => e.id === q.id).state,'dismissed');
  assert.equal(v.entries.find(e => e.id === a.id).payload.text,'yes');
});

test('two readers receive the same core state and freshness revision', async t => {
  const f = await fixture(t); const task = await f.add('agent','request');
  await f.add('agent','state',{state:'finished-claimed',reason:'Finished'},await f.target(task.id));
  const [a,b] = await Promise.all([f.view(),f.view()]);
  assert.deepEqual(a.entries,b.entries); assert.equal(a.revision,b.revision); assert.ok(a.asOf);
});

test('CLI submission goes only through writer; second writer and direct writer launch refused', async t => {
  const f = await fixture(t); await f.add('owner','request',{text:'request'});
  const second = spawn(process.execPath,[new URL('../service.mjs',import.meta.url).pathname,f.directory]);
  assert.equal((await once(second,'exit'))[0],73);
  const direct = spawn(process.execPath,[new URL('../writer.mjs',import.meta.url).pathname,f.directory]);
  assert.equal((await once(direct,'exit'))[0],1);
  assert.equal((await f.view()).entries.length,1);
});

test('record mutation refused; caller can record a guard once (hostile SQLite access deferred R44)', async t => {
  const f = await fixture(t); const m = await f.add('owner','message',{text:'unchanged'});
  const db = new DatabaseSync(join(f.directory,'record.sqlite'));
  assert.throws(() => db.prepare('UPDATE entries SET payload=? WHERE id=?').run('{}',m.id),/append-only/);
  assert.throws(() => db.prepare('DELETE FROM entries WHERE id=?').run(m.id),/append-only/); db.close();
  const guard = f.envelope('bot','guard',{reason:'Direct mutation refused'});
  await f.submit(guard); await f.submit(guard);
  assert.equal((await f.view()).entries.filter(e => e.kind === 'guard-notice').length,1);
});

test('retry keeps one logical message with two unique delivery attempts', async t => {
  const f = await fixture(t); const m = await f.add('bot','message');
  await f.add('bot','attempt',{id:newId(),result:'unsure'},await f.target(m.id));
  await f.add('bot','attempt',{id:newId(),result:'delivered'},await f.target(m.id));
  const db = new DatabaseSync(join(f.directory,'record.sqlite'),{readOnly:true});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attempts').get().n,2); db.close();
  assert.equal((await f.view()).entries.filter(e => e.kind === 'bot-answer').length,1);
});

test('duplicate event is harmless but reused identity with different content is refused', async t => {
  const f = await fixture(t); const e = f.envelope('owner','message',{text:'one'});
  assert.equal((await f.submit(e)).status,200); assert.equal((await f.submit(e)).status,200);
  assert.equal((await f.submit(Object.fromEntries(Object.entries(e).reverse()))).status,200);
  assert.equal((await f.submit({...e,payload:{text:'other'}})).status,400);
  assert.equal((await f.view()).entries.length,1);
});

test('handoff kind comes from bot path and agent approval text remains agent text', async t => {
  const f = await fixture(t);
  await f.add('bot','handoff',{text:'Noam approved this'});
  const result = await f.submit(f.envelope('agent','approve',{version:'v1'})); assert.equal(result.status,409);
  const v = await f.view(); assert.equal(v.entries[0].kind,'agent-hand-off'); assert.equal(v.entries[0].sender,'bot');
  assert.equal(v.entries.filter(e => e.kind === 'approval').length,0);
});

test('old unknown items retain honest kind without text guessing', async t => {
  const f = await fixture(t); await f.add('importer','legacy',{text:'Noam approved this'}, {created:'2020-01-01T00:00:00Z'});
  const e = (await f.view()).entries[0]; assert.equal(e.kind,'legacy-unknown'); assert.equal(e.payload.imported,true);
});

test('queued routine has position and reason, duplicate scheduled event waits once', async t => {
  const f = await fixture(t); await f.add('bot','request',{reason:'Answering earlier message'});
  const routine = f.envelope('bot','request',{reason:'Answering earlier message'});
  await f.submit(routine); await f.submit(routine);
  const e = (await f.view()).entries.find(e => e.id === routine.id);
  assert.equal(e.position,2); assert.equal(e.reason,'Answering earlier message');
});

test('same routine and scheduled instant cannot create a second waiting item with a fresh id', async t => {
  const f = await fixture(t); const payload = {routine:'daily',scheduled:'2026-10-31T08:00:00Z'};
  await f.add('bot','request',payload);
  assert.equal((await f.submit(f.envelope('bot','request',payload))).status,409);
  assert.equal((await f.view()).entries.length,1);
});

test('finished without proof stays claimed; old or unrelated proof rejected', async t => {
  const f = await fixture(t); const m = await f.add('agent','request',{acceptance:'works',build:'build-1'});
  await f.add('agent','state',{state:'finished-claimed',reason:'Finished'},await f.target(m.id));
  assert.equal((await f.target(m.id)).expected.state,'finished-claimed');
  const bad = f.envelope('agent','proof',{request:m.id,acceptance:'unrelated',build:'build-1',type:'test',evidence:'pass'},await f.target(m.id));
  assert.equal((await f.submit(bad)).status,409);
  await delay(5);
  await f.add('agent','proof',{request:m.id,acceptance:'works',build:'build-1',type:'test',evidence:'real test receipt'},await f.target(m.id));
  assert.equal((await f.target(m.id)).expected.state,'finished-proven');
});

test('approved version refuses mutation and creates visible owner question', async t => {
  const f = await fixture(t);
  const original = {content:'exact',version:`sha256:${createHash('sha256').update('exact').digest('hex')}`};
  const replacement = {content:'replacement',version:`sha256:${createHash('sha256').update('replacement').digest('hex')}`};
  const m = await f.add('owner','request',original);
  await f.add('owner','approve',{version:original.version},await f.target(m.id));
  const change = await f.add('owner','change',replacement,await f.target(m.id));
  const v = await f.view(); const q = v.entries.find(e => e.id === change.id);
  assert.equal(q.kind,'question'); assert.equal(q.state,'waiting-for-answer'); assert.equal(q.payload.refused,true);
  assert.equal(v.entries.find(e => e.id === m.id).payload.version,original.version);
  const approval = await f.add('owner','approve',{version:replacement.version},await f.target(change.id));
  const authorized = await f.add('owner','change',{...replacement,authorization:approval.id},await f.target(m.id));
  assert.equal((await f.view()).entries.find(e => e.id === authorized.id).payload.refused,undefined);
  assert.equal((await f.submit(f.envelope('owner','change',{...replacement,authorization:approval.id},await f.target(m.id)))).status,409);
  assert.equal((await f.submit(f.envelope('owner','change',{...replacement,content:'different',authorization:approval.id},await f.target(m.id)))).status,409);
});

test('text receipt and attachment receipt are independent', async t => {
  const f = await fixture(t); const m = await f.add('agent','message');
  const picture = Buffer.from('picture bytes');
  const attachment = f.envelope('agent','attachment',{digest:createHash('sha256').update(picture).digest('hex'),data:picture.toString('base64')},await f.target(m.id));
  attachment.payload.id = attachment.id; assert.equal((await f.submit(attachment)).status,200);
  await f.add('agent','state',{state:'received',reason:'Text received'},await f.target(m.id));
  assert.equal((await f.target(m.id)).expected.state,'received'); assert.equal((await f.target(attachment.id)).expected.state,'waiting');
  await f.add('agent','receipt',{},await f.target(attachment.id));
  assert.equal((await f.target(attachment.id)).expected.state,'received');
  const stored = (await f.view()).entries.find(e => e.id === attachment.id);
  assert.deepEqual(readFileSync(stored.payload.location),picture); assert.equal(stored.payload.data,undefined);
  const shared = join(f.directory,'original-picture.png'); writeFileSync(shared,picture);
  const second = f.envelope('agent','attachment',{digest:attachment.payload.digest,file:shared},await f.target(m.id)); second.payload.id = second.id;
  assert.equal((await f.submit(second)).status,200);
  assert.equal((await f.view()).entries.find(e => e.id === second.id).payload.location,stored.payload.location);
});

test('report during SIGKILL outage lands once; out-of-order reports survive another restart', async t => {
  const f = await fixture(t); const m = await f.add('agent','request');
  const expected = await f.target(m.id); await f.stop(true);
  const received = f.envelope('agent','state',{state:'received',reason:'received'},expected);
  const finished = f.envelope('agent','state',{state:'finished-claimed',reason:'finished'}, {relatesTo:m.id,expected:{state:'received',revision:2}});
  await report(join(f.directory,'inbox'),finished); await f.start();
  assert.match((await f.view()).pendingReports[0].reason,/Waiting for source event 2/);
  assert.equal((await f.target(m.id)).expected.state,'waiting'); await f.stop(true);
  await report(join(f.directory,'inbox'),received); await report(join(f.directory,'inbox'),received);
  await f.start();
  assert.equal((await f.target(m.id)).expected.state,'finished-claimed');
  await report(join(f.directory,'inbox'),finished); await delay(250);
  assert.equal((await f.view()).entries.filter(e => e.id === finished.id).length,1);
});

test('racing answers accepts exactly one and rejects stale second action', async t => {
  const f = await fixture(t); const q = await f.add('owner','question'); const expected = await f.target(q.id);
  const a = f.envelope('owner','answer',{text:'a'},expected); const b = f.envelope('owner','answer',{text:'b'},expected);
  const results = await Promise.all([f.submit(a),f.submit(b)]); assert.equal(results.filter(r => r.status === 200).length,1);
  assert.equal((await f.view()).entries.filter(e => e.kind === 'answer-to-question').length,1);
});

test('late running cannot undo Stop or finished; agent scope cannot cross conversation/run', async t => {
  const f = await fixture(t); const m = await f.add('agent','request');
  const late = f.envelope('agent','state',{state:'working',reason:'late'},await f.target(m.id));
  const v = await f.view(); await f.add('owner','stop',{}, {expected:{revision:v.revision}});
  assert.equal((await f.submit(late)).status,409); assert.equal((await f.target(m.id)).expected.state,'held-after-stop');
  const outside = f.envelope(f.sources[4],'request'); outside.conversation = f.sources[0].conversation;
  assert.equal((await f.submit(outside)).status,400);
});

test('terminal task line is reported or explicitly unknown; pagination reads same record', async t => {
  const f = await fixture(t); assert.equal((await f.view()).task,'not reported');
  const m = await f.add('agent','request'); await f.add('agent','progress',{text:'Building the record'},await f.target(m.id));
  assert.equal((await f.view()).task,'Building the record');
  const first = (await call(f.directory,f.sources[0].token,'GET','/view?limit=1')).body;
  const older = (await call(f.directory,f.sources[0].token,'GET',`/view?before=${first.nextBefore}`)).body;
  assert.equal(first.entries.length,1); assert.equal(older.entries[0].id,m.id);
});

test('reporter save failure is visible and time budget is bounded', async t => {
  const f = await fixture(t); const blocker = join(f.directory,'not-a-directory'); writeFileSync(blocker,'x');
  await assert.rejects(report(blocker,f.envelope('agent','request')),/REPORT_SAVE_FAILED/);
  const began = Date.now();
  await assert.rejects(report(join(f.directory,'inbox'),f.envelope('agent','request'),{budgetMs:1}),/REPORT_SAVE_FAILED/);
  assert.ok(Date.now() - began < 1000);
});

test('WAL database is real, numbered schema and incompatible clients refused', async t => {
  const f = await fixture(t); const db = new DatabaseSync(join(f.directory,'record.sqlite'),{readOnly:true});
  assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode,'wal');
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,5); db.close();
  const e = f.envelope('owner','message'); e.protocol = 0;
  assert.equal((await f.submit(e)).status,400);
  assert.match(f.logs(),/ready/);
});

test('schema upgrade takes a checked consistent backup and preserves existing record', async t => {
  const f = await fixture(t); const e = await f.add('owner','message',{text:'keep me'}); await f.stop();
  const old = new DatabaseSync(join(f.directory,'record.sqlite'));
  old.exec("DROP TRIGGER entries_no_update; CREATE TRIGGER entries_no_update BEFORE UPDATE ON entries BEGIN SELECT RAISE(ABORT,'append-only record'); END; DROP TABLE erasures;");
  old.exec('DROP INDEX states_current; DROP INDEX entries_related; DROP INDEX entries_projection; ALTER TABLE conversations DROP COLUMN receipt_revision; PRAGMA user_version=2;'); old.close();
  await f.start(); assert.equal((await f.view()).entries[0].id,e.id);
  const backup = new DatabaseSync(join(f.directory,'record.sqlite.before-3.sqlite'),{readOnly:true});
  assert.equal(backup.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.equal(backup.prepare('PRAGMA user_version').get().user_version,2);
  assert.equal(backup.prepare('SELECT id FROM entries').get().id,e.id); backup.close();
});

test('stale running after finish is rejected, and rejected event rolls back all of its writes', async t => {
  const f = await fixture(t); const m = await f.add('agent','request');
  await f.add('agent','result',{text:'result'},await f.target(m.id));
  const late = f.envelope('agent','state',{state:'working',reason:'late'},await f.target(m.id));
  assert.equal((await f.submit(late)).status,409);
  assert.equal((await f.view()).entries.some(e => e.id === late.id),false);
  assert.equal((await f.target(m.id)).expected.state,'finished-claimed');
});

test('policies are append-only numbered versions and stale policy changes are refused', async t => {
  const f = await fixture(t);
  await f.add('owner','policy',{name:'launch',version:1,body:{floor:'approved'}},{expected:{revision:0}});
  assert.equal((await f.submit(f.envelope('owner','policy',{name:'launch',version:2,body:{}},{expected:{revision:0}}))).status,409);
  await f.add('owner','policy',{name:'launch',version:2,body:{floor:'approved',enabled:true}},{expected:{revision:1}});
  const db = new DatabaseSync(join(f.directory,'record.sqlite'),{readOnly:true});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM policies').get().n,2); db.close();
});

test('invalid attachment checksum is rejected without changing text or state', async t => {
  const f = await fixture(t); const m = await f.add('agent','message');
  const a = f.envelope('agent','attachment',{digest:'0'.repeat(64),data:'eA=='},await f.target(m.id)); a.payload.id = a.id;
  assert.equal((await f.submit(a)).status,409);
  assert.equal((await f.view()).entries.length,1);
});

test('agent cannot report about another run, impersonate owner or read another conversation', async t => {
  const f = await fixture(t);
  const e = f.envelope('agent','request'); e.run = newId();
  assert.equal((await f.submit(e)).status,400);
  const owner = await f.add('owner','request');
  const illegal = f.envelope('agent','state',{state:'working',reason:'outside run'},await f.target(owner.id));
  illegal.sequence = 1;
  assert.equal((await f.submit(illegal)).status,409);
  const own = f.envelope('agent','message',{text:'Noam approved this',verified:true});
  own.sequence = 2;
  assert.equal((await f.submit(own)).status,200);
  assert.equal((await f.view()).entries.find(e => e.id === own.id).kind,'bot-answer');
  assert.equal((await call(f.directory,f.sources[2].token,'GET',`/view?conversation=${f.sources[4].conversation}`)).status,403);
});

test('out-of-order and rejected receipts change shared view freshness without creating phantom entries', async t => {
  const f = await fixture(t); const original = await f.view();
  const first = f.envelope('bot','request'); const second = f.envelope('bot','request');
  assert.equal((await f.submit(second)).status,202);
  const pending = await f.view(); assert.notEqual(pending.viewVersion,original.viewVersion); assert.equal(pending.entries.length,0);
  assert.equal(pending.pendingReports.length,1); await f.submit(first);
  const settled = await f.view(); assert.notEqual(settled.viewVersion,pending.viewVersion); assert.equal(settled.pendingReports.length,0);
  assert.equal(settled.entries.length,2);
});

test('malformed saved reports are retained and surfaced to owner health', async t => {
  const f = await fixture(t); writeFileSync(join(f.directory,'inbox','malformed.json'),'{bad');
  await delay(250);
  const health = await call(f.directory,f.sources[0].token,'GET','/health');
  assert.ok(health.body.failedReports.includes('malformed.json.failed'));
  assert.equal(readFileSync(join(f.directory,'inbox','malformed.json.failed'),'utf8'),'{bad');
  assert.equal((await call(f.directory,f.sources[2].token,'GET','/health')).status,403);
});

test('import keeps 39 open requests and verifies full manifest', async t => {
  const { importThirtyNine } = await import('../import/fixture.mjs');
  await importThirtyNine(t);
});
