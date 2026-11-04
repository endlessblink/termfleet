import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { digest, repairScopeFile, repairCompletionDecision } from './reliability-gate.mjs';

const directory = (env = process.env) => env.TERMFLEET_RELIABILITY_DIR || path.join(env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'termfleet/reliability');
const fileFor = (kind, id, env) => path.join(directory(env), `${kind}-${digest(id)}.json`);
const read = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
const save = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value), { mode: 0o600 }); };
const saveRepair = (context, env) => {
  const scopeFile=repairScopeFile(context.sessionId,directory(env));
  const previous=read(scopeFile);
  const sameOwner=previous?.sessionId===context.sessionId && previous?.repo===context.repo;
  const registeredRequestIds=[...new Set([...(sameOwner ? previous.registeredRequestIds || [previous.requestId] : []),context.requestId])];
  // Persist admission before the request record: interruption leaves an explicit
  // unreadable/missing reference, never a silently forgotten repair.
  save(scopeFile,{...context,registeredRequestIds});
  save(fileFor('request',context.requestId,env),context);
};

// An explicit canonical --req can recover its real conversation identity when
// desktop launches omit provider environment variables. Read only bounded first
// record metadata, never user/assistant transcript bodies.
export function recordCanonicalTranscriptIntake({ item, repo }, { env = process.env } = {}) {
  if (!item || !path.isAbsolute(item.source || '') || !path.isAbsolute(repo || '')) return false;
  try {
    const codex = fs.realpathSync(env.CODEX_HOME || path.join(env.HOME || os.homedir(), '.codex'));
    let source;
    try { source = fs.realpathSync(item.source); }
    catch (error) {
      if (error.code !== 'ENOENT') return false;
      try { fs.lstatSync(item.source); return false; }
      catch (missing) { if (missing.code !== 'ENOENT') return false; }
      // Codex moves the file on archival; the ledger's original source remains
      // its owner identity. Only a missing file under the real sessions tree may
      // resolve the exact archived basename, never an external or invalid source.
      const parent = fs.realpathSync(path.dirname(item.source));
      const sessions = path.join(codex, 'sessions');
      if (parent !== sessions && !parent.startsWith(sessions + path.sep)) return false;
      source = fs.realpathSync(path.join(codex, 'archived_sessions', path.basename(item.source)));
    }
    if (!['sessions', 'archived_sessions'].some(dir => source.startsWith(path.join(codex, dir) + path.sep))) return false;
    const fd=fs.openSync(source,'r');
    let first;
    try {
      const bytes=Buffer.alloc(65536), byte=Buffer.alloc(1);
      let count=0, ended=false;
      while(count<bytes.length && fs.readSync(fd,byte,0,1,null)===1) {
        if(byte[0]===10) { ended=true; break; }
        bytes[count++]=byte[0];
      }
      if(!ended) return false;
      first=JSON.parse(bytes.subarray(0,count).toString('utf8'));
    } finally { fs.closeSync(fd); }
    const meta=first?.payload;
    if(first?.type!=='session_meta' || !/^[a-f0-9-]{36}$/.test(meta?.id || '') || !source.endsWith(`-${meta.id}.jsonl`) || fs.realpathSync(meta.cwd)!==fs.realpathSync(repo)) return false;
    const declared=env.CODEX_THREAD_ID || env.CODEX_SESSION_ID || env.CLAUDE_SESSION_ID || env.OPENCODE_SESSION_ID;
    if(declared && declared!==meta.id) return false;
    if (!recordRepairIntake({sessionId:meta.id,repo,items:[item],paneId:env.TERMFLEET_PANE_ID},{env})) return false;
    return {sessionId:meta.id};
  } catch { return false; }
}

// Called only after canonical owner-message capture, never by prose classification.
export function recordRepairIntake({ sessionId, repo, items, paneId }, { env = process.env } = {}) {
  if (!sessionId || !path.isAbsolute(repo || '') || !Array.isArray(items) || !items.length || items.some(item => !/^R-\d+$/.test(item.id) || !item.msgId || !item.source)) return false;
  const intake = { version: 1, sessionId, repo: path.resolve(repo), requests: items.map(({id,msgId,source}) => ({id,msgId,source})), requestIds: [...new Set(items.map(item => item.id))], ownerMessages: [...new Set(items.map(item => item.msgId))], sources: [...new Set(items.map(item => item.source))] };
  save(fileFor('intake', sessionId, env), intake);
  if (paneId) save(fileFor('pane-intake', paneId, env), intake);
  return true;
}

export function registerCauseRepair({ task, cause, requestId, repo = process.cwd() }, { env = process.env } = {}) {
  if (!task || typeof cause?.rule !== 'string' || cause.rule.length < 30 || typeof cause?.change !== 'string' || cause.change.length < 30) return { registered: false, gap: 'a validated structural cause is required' };
  const sessionId = env.CODEX_THREAD_ID || env.CODEX_SESSION_ID || env.CLAUDE_SESSION_ID || env.OPENCODE_SESSION_ID;
  let intake;
  try { intake = sessionId ? read(fileFor('intake', sessionId, env)) : env.TERMFLEET_PANE_ID ? read(fileFor('pane-intake', env.TERMFLEET_PANE_ID, env)) : null; } catch { return { registered: false, gap: 'canonical request intake is unreadable' }; }
  if (!intake || intake.version !== 1 || !intake.sessionId || intake.repo !== path.resolve(repo) || (sessionId && intake.sessionId !== sessionId)) return { registered: false, gap: 'no canonical request intake is bound to this session and repository' };
  const selected = requestId || (intake.requestIds.length === 1 ? intake.requestIds[0] : null);
  if (!selected || !intake.requestIds.includes(selected)) return { registered: false, gap: 'the cause needs one of this session\'s exact request ids' };
  const requestFile = fileFor('request', selected, env);
  let prior;
  try { prior = read(requestFile); } catch { return { registered: false, gap: 'prior repair ownership is unreadable' }; }
  if (prior && (prior.sessionId !== intake.sessionId || prior.repo !== intake.repo)) return { registered: false, gap: 'this repair already belongs to another session or repository' };
  const context = { version: 1, kind: 'repair', requestId: selected, sessionId: intake.sessionId, repo: intake.repo,
    ownerRequest: intake.requests?.find(item => item.id === selected),
    cause: { failedRule: cause.rule, replacementRule: cause.change }, producer: { kind: 'termfleet-plan-cause', task, at: cause.at },
    ...(cause.test ? { regressionTest: cause.test } : {}) };
  // A new cause invalidates the earlier chain; it never carries old success forward.
  saveRepair(context,env);
  return { registered: true, requestId: selected, sessionId: intake.sessionId };
}

export function repairRequestCompletion(requestId, { repo, item, env = process.env, evaluate = repairCompletionDecision, deadline } = {}) {
  let context;
  try { context = read(fileFor('request', requestId, env)); } catch { return { allow: false, state: 'unverified', gaps: ['registered repair ownership is unreadable'] }; }
  if (!context) return { allow: true, state: 'unscoped', gaps: [] };
  if (item && (!context.ownerRequest?.msgId || !context.ownerRequest?.source)) return { allow: false, state: 'unverified', gaps: ['registered repair lacks canonical request identity'] };
  if (item && (context.ownerRequest?.msgId !== item.msgId || context.ownerRequest?.source !== item.source)) return { allow: true, state: 'unscoped', gaps: [] };
  if (context.requestId !== requestId || (repo && context.repo !== path.resolve(repo)) || context.producer?.kind !== 'termfleet-plan-cause') return { allow: false, state: 'unverified', gaps: ['registered repair does not match this request and repository'] };
  if (context.lifecycle?.state === 'owner-confirmed') return { allow: true, state: 'owner-confirmed', gaps: [] };
  return evaluate(context, { deadline });
}

// The canonical request writer calls this only after verifying the signed owner
// message against the delivered request. This is producer provenance, not a
// security boundary against arbitrary local filesystem edits.
export function recordOwnerConfirmedRepair(item, ownerMsg, { env = process.env } = {}) {
  const file = fileFor('request', item.id, env);
  const context = read(file);
  if (!context || context.ownerRequest?.msgId !== item.msgId || context.ownerRequest?.source !== item.source) return false;
  context.lifecycle = { state: 'owner-confirmed', ownerMsg, at: Date.now(), revision: context.revision ?? null };
  saveRepair(context,env);
  return true;
}

export function updateRepairEvidence(context, { env = process.env } = {}) {
  const file = fileFor('request', context?.requestId || '', env);
  let prior;
  try { prior = read(file); } catch { return { updated: false, gap: 'registered repair ownership is unreadable' }; }
  if (!prior || prior.producer?.kind !== 'termfleet-plan-cause' || ['requestId', 'sessionId', 'repo'].some(key => context[key] !== prior[key]) || JSON.stringify(context.cause) !== JSON.stringify(prior.cause) || JSON.stringify(context.producer) !== JSON.stringify(prior.producer)) return { updated: false, gap: 'evidence does not match the existing cause and request owner' };
  const next = { ...prior };
  for (const key of ['revision', 'baseRevision', 'reproduction', 'artifact', 'environment', 'behavior', 'delivered']) if (Object.hasOwn(context, key)) next[key] = context[key];
  if (['revision', 'baseRevision', 'reproduction', 'artifact', 'environment', 'behavior', 'delivered'].some(key => Object.hasOwn(context,key) && JSON.stringify(context[key]) !== JSON.stringify(prior[key]))) delete next.lifecycle;
  saveRepair(next,env);
  return { updated: true };
}

export function filterRepairCompletions(ids, options) {
  const deadline = Date.now() + 10000;
  const allowed = [], unverified = [];
  for (const id of ids) {
    const decision = repairRequestCompletion(id, { ...options, deadline });
    if (decision.allow) allowed.push(id);
    else unverified.push({ id, gaps: decision.gaps });
  }
  return { allowed, unverified };
}
