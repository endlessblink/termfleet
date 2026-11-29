import { refuseRealPlanWriteInTests } from './task-store.mjs';
/** Project-plan authority. Imported checkboxes are historical claims, never proof. */
import { createHash, randomUUID } from 'node:crypto';
import { completionDecision, fixedPlanPolicy, requestCompletionAdmission, consumeCompletionAdmission, agentVerificationReceipt } from './plan-completion.mjs';
import os from 'node:os';
import { renderMasterPlan } from '../../scripts/lib/plan-generate.mjs';
const TASK_LINE = /^- \[( |x)\] (\S+)(.*)$/s;
export const planDigest = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const has = (db, name) => Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name));
export const authorityInitialized = db => has(db, 'plan_meta');
export function ensureSchema(db) { db.exec('CREATE TABLE IF NOT EXISTS plan_lines (pos REAL PRIMARY KEY, kind TEXT NOT NULL, task_id TEXT, done INTEGER, section TEXT, raw TEXT NOT NULL)'); }
function parse(text) {
  let section = null; const ids = new Set();
  const generated = /^<!-- termfleet-plan-generation:\d+; current evidence view -->\n/.test(text);
  return String(text).replace(/^<!-- termfleet-plan-generation:\d+; current evidence view -->\n/, '').split('\n').map((line, i) => {
    let raw = line.replace(/ <!-- historical checked claim; current delivery unverified -->$/, '');
    const progress = generated && / <!-- termfleet-plan-progress-raw:([A-Za-z0-9+/=]+) -->$/.exec(raw);
    if (progress) {
      const original = Buffer.from(progress[1], 'base64').toString('utf8');
      if (!TASK_LINE.test(original) || /[\r\n]/.test(original) || TASK_LINE.exec(original)[2] !== TASK_LINE.exec(raw)?.[2]) throw Error('Invalid generated progress annotation');
      raw = original;
    }
    if (/^## /.test(raw)) section = raw.slice(3).trim();
    const match = TASK_LINE.exec(raw), id = match?.[2];
    if (id && ids.has(id)) throw Error(`Duplicate canonical task ${id}`);
    if (id) ids.add(id);
    return { pos: i + 1, kind: match ? 'task' : 'text', task_id: id || null, done: match ? Number(match[1] === 'x') : null, section, raw };
  });
}
function rows(db) { return has(db, 'plan_lines') ? db.prepare('SELECT * FROM plan_lines ORDER BY pos').all() : []; }
function putAuthority(db, row, previous) {
  const scope = planDigest({ section: row.section, text: row.raw.replace(/^- \[( |x)\] \S+\s*/, '') });
  const changed = previous && previous.scope_sha256 !== scope;
  db.prepare(`INSERT INTO plan_authority VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(task_id) DO UPDATE SET row_revision=excluded.row_revision,scope_revision=excluded.scope_revision,scope_sha256=excluded.scope_sha256,legacy_checked=excluded.legacy_checked,active=1,lifecycle=excluded.lifecycle,completion_json=excluded.completion_json`).run(row.task_id,
    previous ? previous.row_revision + 1 : 1, previous ? previous.scope_revision + Number(changed) : 1, scope, previous?.policy_revision ?? null,
    Number(Boolean(previous?.legacy_checked || row.done)), 1, changed ? 'verifying' : previous?.lifecycle || 'open', changed ? null : previous?.completion_json ?? null);
}
/** Explicit migration boundary. Readers never create or migrate authority. */
export function initializePlanAuthority(db, { legacyViews } = {}) {
  refuseRealPlanWriteInTests(db);
  if (authorityInitialized(db)) return;
  ensureSchema(db); const legacy = rows(db); parse(legacy.map(row => row.raw).join('\n'));
  db.exec('PRAGMA busy_timeout=3000; BEGIN IMMEDIATE');
  try {
    db.exec(`CREATE TABLE plan_meta (singleton INTEGER PRIMARY KEY CHECK(singleton=1), schema_version INTEGER NOT NULL, generation INTEGER NOT NULL, exported_generation INTEGER NOT NULL, migration_snapshot TEXT NOT NULL);
      CREATE TABLE plan_authority (task_id TEXT PRIMARY KEY, row_revision INTEGER NOT NULL, scope_revision INTEGER NOT NULL, scope_sha256 TEXT NOT NULL, policy_revision INTEGER, legacy_checked INTEGER NOT NULL, active INTEGER NOT NULL, lifecycle TEXT NOT NULL, completion_json TEXT);
      CREATE TABLE plan_policy_revisions (task_id TEXT NOT NULL, revision INTEGER NOT NULL, digest TEXT NOT NULL, policy_json TEXT NOT NULL, PRIMARY KEY(task_id,revision));
      CREATE TABLE plan_operations (operation_id TEXT PRIMARY KEY, request_sha256 TEXT NOT NULL, task_id TEXT, before_json TEXT NOT NULL, after_json TEXT NOT NULL, generation INTEGER NOT NULL, result_json TEXT NOT NULL);
      CREATE TABLE plan_generations (generation INTEGER PRIMARY KEY, source_snapshot TEXT NOT NULL, imported_source TEXT, carried_sha256 TEXT, detailed_bytes TEXT, master_bytes TEXT, detailed_sha256 TEXT, master_sha256 TEXT, state TEXT NOT NULL, error TEXT);
      CREATE UNIQUE INDEX plan_canonical_ids ON plan_lines(task_id) WHERE kind='task';`);
    db.prepare('INSERT INTO plan_meta VALUES(1,1,0,-1,?)').run(JSON.stringify(legacy));
    for (const row of legacy.filter(row => row.kind === 'task')) putAuthority(db, row);
    db.prepare("INSERT INTO plan_generations(generation,source_snapshot,imported_source,state) VALUES(0,?,?,'pending')").run(JSON.stringify(legacy), legacy.map(row => row.raw).join('\n'));
    if (legacyViews) db.prepare('UPDATE plan_generations SET detailed_bytes=?,detailed_sha256=?,master_bytes=?,master_sha256=? WHERE generation=0').run(legacyViews.detailed ?? null, typeof legacyViews.detailed === 'string' ? planDigest(legacyViews.detailed) : null, legacyViews.master ?? null, typeof legacyViews.master === 'string' ? planDigest(legacyViews.master) : null);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
function requireAuthority(db) { if (!authorityInitialized(db)) throw Error('Plan authority migration required; use explicit plan-door migrate or import on a verified copy first.'); }
function singleLine(value, name) { if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)) throw Error(`${name} must be one non-empty line`); }
function mutate(db, request, options, change) {
  refuseRealPlanWriteInTests(db); requireAuthority(db); const operationId = options.operationId || randomUUID(), requestSha = planDigest(request);
  db.exec('PRAGMA busy_timeout=3000; BEGIN IMMEDIATE');
  try {
    const prior = db.prepare('SELECT * FROM plan_operations WHERE operation_id=?').get(operationId);
    if (prior) { if (prior.request_sha256 !== requestSha) throw Error('Conflicting operation retry'); db.exec('COMMIT'); return JSON.parse(prior.result_json); }
    const meta = db.prepare('SELECT * FROM plan_meta').get();
    if (options.expectedGeneration !== undefined && options.expectedGeneration !== meta.generation) throw Error('Plan generation conflict');
    const before = request.id ? db.prepare('SELECT * FROM plan_authority WHERE task_id=? AND active=1').get(request.id) : null;
    if (request.id && !before) throw Error(`Unknown task ${request.id}`);
    if (options.expectedRevision !== undefined && options.expectedRevision !== before?.row_revision) throw Error('Task revision conflict');
    const result = change(before), generation = meta.generation + 1;
    db.prepare('UPDATE plan_meta SET generation=?').run(generation);
    const previousImport = db.prepare('SELECT imported_source FROM plan_generations WHERE imported_source IS NOT NULL ORDER BY generation DESC LIMIT 1').get()?.imported_source ?? '';
    db.prepare("INSERT INTO plan_generations(generation,source_snapshot,imported_source,state) VALUES(?,?,?,'pending')").run(generation, JSON.stringify(rows(db)), request.kind === 'import' ? request.text : previousImport);
    db.prepare('INSERT INTO plan_operations VALUES(?,?,?,?,?,?,?)').run(operationId, requestSha, request.id || null, JSON.stringify(before), JSON.stringify(request.id ? db.prepare('SELECT * FROM plan_authority WHERE task_id=?').get(request.id) : rows(db)), generation, JSON.stringify(result ?? null));
    if (options.projection) {
      const { carried, carriedSha256 } = options.projection;
      stagePlanProjection(db, generation, { detailed: renderTasksMd(db, { generation }), master: renderMasterPlan(db, { carried, generation }), carriedSha256 });
    }
    db.exec('COMMIT'); return result;
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
export function importTasksMd(db, text, options = {}) {
  const input = parse(text); initializePlanAuthority(db, options);
  return mutate(db, { kind: 'import', text }, options, () => {
    const prior = new Map(db.prepare('SELECT * FROM plan_authority').all().map(row => [row.task_id, row]));
    db.exec('DELETE FROM plan_lines; UPDATE plan_authority SET active=0'); const insert = db.prepare('INSERT INTO plan_lines VALUES(?,?,?,?,?,?)');
    for (const row of input) { insert.run(row.pos, row.kind, row.task_id, row.done, row.section, row.raw); if (row.kind === 'task') putAuthority(db, row, prior.get(row.task_id)); }
    return { imported: input.filter(row => row.kind === 'task').length };
  });
}
export function renderImportedSource(db) {
  if (!authorityInitialized(db)) return rows(db).map(row => row.raw).join('\n');
  return db.prepare('SELECT imported_source FROM plan_generations WHERE imported_source IS NOT NULL ORDER BY generation DESC LIMIT 1').get()?.imported_source || '';
}
export function taskList(db) {
  const authority = authorityInitialized(db) ? new Map(db.prepare('SELECT * FROM plan_authority WHERE active=1').all().map(row => [row.task_id, row])) : new Map();
  const notes = new Map();
  if (authorityInitialized(db)) for (const operation of db.prepare('SELECT task_id,result_json FROM plan_operations WHERE task_id IS NOT NULL ORDER BY generation').all()) {
    const result = JSON.parse(operation.result_json);
    if (result?.id === operation.task_id && typeof result.note === 'string') {
      if (!notes.has(operation.task_id)) notes.set(operation.task_id, []);
      notes.get(operation.task_id).push(result.note);
    }
  }
  return rows(db).filter(row => row.kind === 'task').map(row => {
    const a = authority.get(row.task_id), decision = completionDecision(a, db);
    return { id: row.task_id, done: decision.done, state: decision.state, gap: decision.gap, legacyChecked: Boolean(a?.legacy_checked || row.done), revision: a?.row_revision ?? 0, scopeRevision: a?.scope_revision ?? 0, policyRevision: a?.policy_revision ?? null, section: row.section, raw: row.raw, notes: notes.get(row.task_id) || [] };
  });
}
export function renderTasksMd(db, { generation } = {}) {
  const tasks = new Map(taskList(db).map(row => [row.id, row]));
  const body = rows(db).map(row => {
    if (row.kind !== 'task') return row.raw;
    const task = tasks.get(row.task_id);
    return row.raw.replace(/^- \[( |x)\]/, `- [${task.done ? 'x' : ' '}]`) + (task.notes.length ? ` — ${planProgressText(task.notes)} <!-- termfleet-plan-progress-raw:${Buffer.from(row.raw).toString('base64')} -->` : '') + (task.legacyChecked ? ' <!-- historical checked claim; current delivery unverified -->' : '');
  }).join('\n');
  return generation === undefined ? body : `<!-- termfleet-plan-generation:${generation}; current evidence view -->\n${body}`;
}
/** Escape progress as text in both Markdown views; notes never become task source. */
export const planProgressText = notes => `Progress: ${notes.map(note => note.replace(/[&<>"'|\\[\]`*_{}()#!-]/g, character => `&#${character.charCodeAt(0)};`)).join('; ')}`;
export function setTaskStatus(db, id, status, options = {}) {
  if (!['done', 'open', 'working', 'verifying'].includes(status)) throw Error('Invalid task status');
  const actor=options.actor||process.env.CODEX_THREAD_ID||process.env.CLAUDE_CODE_SESSION_ID||`local user:${os.userInfo().username}`;
  const details=Object.fromEntries(['verification','commit','reason'].filter(key=>options[key]!==undefined).map(key=>[key,options[key]]));
  if(Object.keys(details).length)details.actor=actor;
  return mutate(db, { kind: 'status', id, status, ...details }, options, row => {
    if (status === 'done') {
      const receipt=options.verification!==undefined||options.commit!==undefined
        ?agentVerificationReceipt(row,{verification:options.verification,commit:options.commit,actor})
        :consumeCompletionAdmission(db,row,options.admission);
      db.prepare("UPDATE plan_authority SET row_revision=row_revision+1,lifecycle='done',completion_json=? WHERE task_id=?").run(JSON.stringify(receipt),id);
      return {id,status,revision:row.row_revision+1,evidence:receipt,...(receipt.kind==='agent-verification'?{
        note:`Agent-verified Done by ${actor} at ${new Date(receipt.verifiedAt).toISOString()}: ${receipt.verification}; commit ${receipt.commit}. Owner acceptance and real-use evidence are separate.`}: {})};
    }
    const reopening=row.lifecycle==='done';
    if(reopening) { singleLine(options.reason,'Reopening reason'); singleLine(actor,'Reopening actor'); }
    const at=Date.now();
    db.prepare('UPDATE plan_authority SET row_revision=row_revision+1,lifecycle=?,completion_json=NULL WHERE task_id=?').run(status==='open'?'reopened':status, id);
    return { id, status, revision: row.row_revision + 1, ...(reopening?{actor,at,reason:options.reason,
      note:`Reopened to ${status} by ${actor} at ${new Date(at).toISOString()}: ${options.reason}`}:{}) };
  });
}
export function registerPlanPolicy(db,id,recipe,options={}) {
  return mutate(db,{kind:'policy',id,recipe},options,row=>{
    const raw=db.prepare("SELECT raw FROM plan_lines WHERE kind='task' AND task_id=?").get(id).raw;
    const policy=fixedPlanPolicy(row,raw,recipe),json=JSON.stringify(policy),digest=planDigest(json);
    const previous=row.policy_revision===null?null:db.prepare('SELECT * FROM plan_policy_revisions WHERE task_id=? AND revision=?').get(id,row.policy_revision);
    if(previous?.policy_json===json)return {id,policyRevision:row.policy_revision};
    if(previous) {
      const prior=JSON.parse(previous.policy_json);
      if(JSON.stringify({...prior,scopeSha256:policy.scopeSha256,scopeRevision:policy.scopeRevision})!==json)throw Error('Unsupported policy change or evidence requirement downgrade');
    } else if(row.scope_revision!==1)throw Error('A new fixed policy cannot replace a previously different acceptance scope');
    const revision=(row.policy_revision||0)+1;
    db.prepare('INSERT INTO plan_policy_revisions VALUES(?,?,?,?)').run(id,revision,digest,json);
    db.prepare('UPDATE plan_authority SET row_revision=row_revision+1,policy_revision=?,completion_json=NULL WHERE task_id=?').run(revision,id);
    return {id,policyRevision:revision};
  });
}
export function completePlanTask(db,id,options={}) {
  if(options.operationId&&db.prepare('SELECT 1 FROM plan_operations WHERE operation_id=?').get(options.operationId))return setTaskStatus(db,id,'done',options);
  const admission=requestCompletionAdmission(db,id);
  return setTaskStatus(db,id,'done',{...options,admission});
}
export function editTask(db, id, text, options = {}) {
  singleLine(text, 'Task text');
  return mutate(db, { kind: 'scope', id, text }, options, prior => {
    const row = db.prepare("SELECT * FROM plan_lines WHERE kind='task' AND task_id=?").get(id); row.raw = `- [${row.done ? 'x' : ' '}] ${id} ${text}`;
    db.prepare('UPDATE plan_lines SET raw=? WHERE task_id=?').run(row.raw, id); putAuthority(db, row, prior); return { id, revision: prior.row_revision + 1 };
  });
}
export function appendTaskNote(db, id, note, options = {}) {
  singleLine(note, 'Progress note');
  return mutate(db, { kind: 'note', id, note }, options, prior => { db.prepare('UPDATE plan_authority SET row_revision=row_revision+1 WHERE task_id=?').run(id); return { id, note, revision: prior.row_revision + 1 }; });
}
export function addTask(db, { section, prefix, text }, options = {}) {
  singleLine(text, 'Task text'); singleLine(section, 'Section'); if (!/^[A-Za-z][A-Za-z0-9]*$/.test(prefix || '')) throw Error('Invalid task prefix');
  return mutate(db, { kind: 'add', section, prefix, text }, options, () => {
    const nums = db.prepare("SELECT task_id FROM plan_authority WHERE task_id LIKE ?").all(`${prefix}.%`).map(row => Number(row.task_id.slice(prefix.length + 1).replace(/\D.*$/, ''))).filter(Number.isFinite);
    const id = `${prefix}.${(nums.length ? Math.max(...nums) : 0) + 1}`;
    const last = db.prepare("SELECT pos FROM plan_lines WHERE section=? AND kind='task' ORDER BY pos DESC LIMIT 1").get(section) || db.prepare("SELECT pos FROM plan_lines WHERE section=? AND raw LIKE '## %' ORDER BY pos LIMIT 1").get(section);
    if (!last) throw Error(`Unknown section ${section}`);
    let next = db.prepare('SELECT MIN(pos) AS p FROM plan_lines WHERE pos>?').get(last.pos);
    let at = next?.p ? (last.pos + next.p) / 2 : last.pos + 1;
    if (next?.p && !(at > last.pos && at < next.p)) {
      // The gap is used up (each add halves it): re-spread every line to whole numbers, same order, same transaction.
      const order = db.prepare('SELECT pos FROM plan_lines ORDER BY pos').all().map((r) => r.pos);
      db.prepare('UPDATE plan_lines SET pos = -pos').run();
      const move = db.prepare('UPDATE plan_lines SET pos = ? WHERE pos = ?');
      order.forEach((old, i) => move.run(i + 1, -old));
      const lastRow = db.prepare("SELECT pos FROM plan_lines WHERE section=? AND kind='task' ORDER BY pos DESC LIMIT 1").get(section) || { pos: order.indexOf(last.pos) + 1 };
      next = db.prepare('SELECT MIN(pos) AS p FROM plan_lines WHERE pos>?').get(lastRow.pos);
      at = next?.p ? (lastRow.pos + next.p) / 2 : lastRow.pos + 1;
    }
    const row = { pos: at, kind: 'task', task_id: id, done: 0, section, raw: `- [ ] ${id} ${text}` };
    db.prepare('INSERT INTO plan_lines VALUES(?,?,?,?,?,?)').run(row.pos, row.kind, id, 0, section, row.raw); putAuthority(db, row); return id;
  });
}
export function viewDrift(db, fileText) {
  const want = renderTasksMd(db).split('\n'), have = String(fileText).replace(/^<!-- termfleet-plan-generation:\d+; current evidence view -->\n/, '').split('\n');
  for (let i = 0; i < Math.max(want.length, have.length); i++) if (want[i] !== have[i]) return { drift: true, line: i + 1, firstDifference: `line ${i + 1}: database says "${String(want[i] ?? '').slice(0, 80)}", file says "${String(have[i] ?? '').slice(0, 80)}"` };
  return { drift: false };
}
export function planMeta(db) { return authorityInitialized(db) ? db.prepare('SELECT schema_version,generation,exported_generation FROM plan_meta').get() : null; }
export function recordPlanProjection(db, options) {
  return mutate(db, { kind: 'projection', carriedSha256: options.carriedSha256 }, options, () => ({ rendered: true }));
}
function stagePlanProjection(db, generation, { detailed, master, carriedSha256 }) {
  if (generation !== planMeta(db)?.generation) throw Error('Projection generation conflict');
  if (typeof detailed !== 'string' || typeof master !== 'string' || !/^[a-f0-9]{64}$/.test(carriedSha256 || '')) throw Error('Invalid projection outputs');
  const row = db.prepare('SELECT * FROM plan_generations WHERE generation=?').get(generation);
  if (row.detailed_bytes !== null && (row.detailed_bytes !== detailed || row.master_bytes !== master || row.carried_sha256 !== carriedSha256)) throw Error('Committed projection bytes differ; create a new generation');
  db.prepare('UPDATE plan_generations SET detailed_bytes=?,master_bytes=?,detailed_sha256=?,master_sha256=?,carried_sha256=? WHERE generation=?').run(detailed, master, planDigest(detailed), planDigest(master), carriedSha256, generation);
}
