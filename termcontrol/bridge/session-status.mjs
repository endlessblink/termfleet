import {statusDir,fnv} from '../../scripts/lib/agent-status-paths.mjs';
import path from 'node:path';
import {hydrateSessionSnapshot} from '../../shared/sessionSnapshot.mjs';
import {createSessionState, reduceSessionStatus, selectSessionView} from '../../shared/sessionState.mjs';
import {reduceSessionEnvelope} from '../../shared/sessionEnvelope.mjs';
import fs from 'node:fs';
import { transcriptPath as codexTranscriptPath, pendingQuestion as codexPendingQuestion } from './adapters/codex.mjs';
import { tailLines } from './tail.mjs';
import { claudeTranscript } from './paths.mjs';

/** Correlated tool calls are activity evidence, never evidence of successful progress. */
export function pendingToolsFromRecords(records) {
  const pending=new Set();
  for(const row of records){
    const p=row?.payload;
    if(['function_call','custom_tool_call','local_shell_call'].includes(p?.type)&&p.call_id)pending.add(p.call_id);
    if(['function_call_output','custom_tool_call_output'].includes(p?.type))pending.delete(p.call_id);
    if(p?.type==='task_complete')pending.clear();
    for(const b of Array.isArray(row?.message?.content)?row.message.content:[]){
      if(b.type==='tool_use'&&b.id)pending.add(b.id);
      if(b.type==='tool_result')pending.delete(b.tool_use_id);
    }
  }
  return pending.size>0;
}
const toolActivityCache=new Map();
function readPendingTools(pane) {
  try{
    const file=pane.provider==='codex'?codexTranscriptPath(pane):pane.provider==='claude'?claudeTranscript(pane.cwd,pane.sessionId):null;
    if(!file)return null;
    const stat=fs.statSync(file),stamp=stat.size+':'+stat.mtimeMs,cached=toolActivityCache.get(file);
    if(cached?.stamp===stamp)return cached.pending;
    const records=[];for(const line of tailLines(file,256*1024)){try{records.push(JSON.parse(line));}catch{}}
    const pending=pendingToolsFromRecords(records);
    if(toolActivityCache.size>=40)toolActivityCache.delete(toolActivityCache.keys().next().value);
    toolActivityCache.set(file,{stamp,pending});return pending;
  }catch{return null;}
}

/**
 * When a conversation file was last written is the plainest "last used" there
 * is, and it exists even for agents that never wrote a status record (a Codex
 * started by hand, say). 0 when the terminal has no conversation yet.
 */
export function conversationMtime(pane) {
  try {
    const file = pane.provider === 'codex' ? codexTranscriptPath(pane)
      : pane.provider === 'claude' ? claudeTranscript(pane.cwd, pane.sessionId)
      : null;
    return file ? fs.statSync(file).mtimeMs : 0;
  } catch { return 0; }
}

const cache = new Map();

const finite = (value) => typeof value === 'number' && Number.isFinite(value) ? value : null;

function resetAt(value) {
  const number = finite(value);
  if (number != null) return number > 10_000_000_000 ? number : number * 1000;
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function limitSnapshot(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const usedPercent = finite(raw.used_percent);
  if (usedPercent == null) return null;
  return {
    usedPercent,
    remainingPercent: Math.max(0, Math.min(100, 100 - usedPercent)),
    windowMinutes: finite(raw.window_minutes),
    resetsAt: resetAt(raw.resets_at),
  };
}

function namedLimits(rateLimits) {
  const candidates = [rateLimits?.primary, rateLimits?.secondary]
    .map(limitSnapshot)
    .filter(Boolean);
  const byMinutes = (minutes) => candidates.find((item) => item.windowMinutes === minutes) || null;
  // Position decides only for older logs that never said how long a window is: a
  // weekly-only record (primary = 10080 min, no secondary) once showed the same
  // weekly figure as both "5-hour" and "weekly" (2026-10-16).
  const unlabelled = (snapshot) => (snapshot && snapshot.windowMinutes == null ? snapshot : null);
  return {
    // Codex calls these primary and secondary. Prefer their declared window lengths.
    fiveHour: byMinutes(300) || unlabelled(limitSnapshot(rateLimits?.primary)),
    weekly: byMinutes(10080) || unlabelled(limitSnapshot(rateLimits?.secondary)),
  };
}

export function foldCodexStatus(records) {
  let workingSince = null;
  let limits = { fiveHour: null, weekly: null };

  for (const record of records) {
    const payload = record?.payload;
    if (!payload || typeof payload !== 'object') continue;
    if (payload.type === 'task_started') {
      const at = Date.parse(String(record.timestamp || ''));
      workingSince = Number.isFinite(at) ? at : workingSince;
    } else if (payload.type === 'task_complete') {
      workingSince = null;
    } else if (payload.type === 'token_count' && payload.rate_limits) {
      limits = namedLimits(payload.rate_limits);
    }
  }

  return { workingSince, limits };
}

function readLegacySessionStatus(pane) {
  if (pane.provider !== 'codex') return { workingSince: null, limits: { fiveHour: null, weekly: null } };
  const file = codexTranscriptPath(pane);
  if (!file) return { workingSince: null, limits: { fiveHour: null, weekly: null } };

  let stat;
  try { stat = fs.statSync(file); } catch { return { workingSince: null, limits: { fiveHour: null, weekly: null } }; }
  const cached = cache.get(file);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.value;

  const records = [];
  for (const line of tailLines(file, 12 * 1024 * 1024)) {
    try { records.push(JSON.parse(line)); } catch { /* a partial vendor record carries no status */ }
  }
  const value = foldCodexStatus(records);
  cache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, value });
  return value;
}

/** Pure v2 bridge projection. Inventory remains legacy until a verified publisher supplies
 * pane/conversation/run/epoch envelopes; no live transport or mobile UI is switched here. */
export function projectSessionStatusEvents(identity, envelopes, context) {
  let state=createSessionState(identity);
  for (const envelope of envelopes) state=reduceSessionEnvelope(state,envelope,context);
  return {state,view:selectSessionView(state,context.now)};
}

const heads=new Map();
const watchers=new Map();
const subscribers=new Set();
function ensureHeadWatcher(dir) {
 if(watchers.has(dir) || !fs.existsSync(dir)) return;
 try {const watcher=fs.watch(dir,{persistent:false},(_event,name)=>{
  if(name && /^events-[a-f0-9]{8}\.json$/.test(String(name))) {heads.delete(path.join(dir,String(name)));for(const listener of subscribers) listener(String(name));}
 });watcher.on('error',()=>{watchers.delete(dir);heads.clear();});watchers.set(dir,watcher);}catch{/* periodic API verification still reads exact metadata */}
}
export function readSessionEventView(pane,{dir=statusDir(),now=performance.now(),wallNow=Date.now()}={}) {
 ensureHeadWatcher(dir);
 const file=path.join(dir,`events-${fnv(pane.id)}.json`);
 try {
  const stat=fs.statSync(file);if(stat.size>1024*1024) return null;
  let cached=heads.get(file);
  if(!cached || cached.mtime!==stat.mtimeMs || cached.size!==stat.size) {
   cached={mtime:stat.mtimeMs,size:stat.size,head:JSON.parse(fs.readFileSync(file,'utf8'))};heads.set(file,cached);
  }
  const head=cached.head;
   if(!pane.sessionId || head.identity?.paneId!==pane.id || head.provider!==pane.provider || head.identity.sessionId!==pane.sessionId) return null;
  let state=hydrateSessionSnapshot(head,{now,wallNow});if(!state) return null;
  const goal=pane.operatorGoal;
  if(goal?.source==='manual') state=reduceSessionStatus(state,{identity:state.identity,producer:'operator',source:'operator',id:`manual:${goal.updatedAt}:${goal.text}`,at:goal.updatedAt,kind:'goal.set',goal:{text:goal.text,source:'manual'}},{now,wallNow});
   const view=selectSessionView(state,now);
   // Only admitted journal questions qualify for the narrow default-on projection.
   if(view.question && !(state.authorityProducer || state.question?.publisher)) return {...view,question:null};
   return view;
 } catch{return null;}
}
// S2.72: an open question on a Codex helper's own record (an async question sends no hook event) makes it read waiting.
const questionCache=new Map();
function codexOpenQuestion(pane){
 const file=codexTranscriptPath(pane);if(!file) return null;
 let stat;try{stat=fs.statSync(file);}catch{return null;}
 const hit=questionCache.get(file);if(hit && hit.mtime===stat.mtimeMs && hit.size===stat.size) return hit.question;
 let question=null;try{question=codexPendingQuestion(pane);}catch{question=null;}
 questionCache.set(file,{mtime:stat.mtimeMs,size:stat.size,question});
 if(questionCache.size>200) questionCache.delete(questionCache.keys().next().value);
 return question;
}
export function readSessionStatus(pane,options={}) {
 const status=readSessionStatusBase(pane,options);
 if(pane?.provider!=='codex' || status.turn==='waiting' || status.turn==='working') return status;
 const question=(options.codexQuestion ?? codexOpenQuestion)(pane);
 return question ? {...status,turn:'waiting',workingSince:null,openQuestionId:question.sourceId ?? null} : status;
}
function readSessionStatusBase(pane,options={}) {
 const legacy={...readLegacySessionStatus(pane),pendingTools:readPendingTools(pane)},view=readSessionEventView(pane,options);
 const authority=options.authority ?? process.env.TERMFLEET_STATUS_AUTHORITY==='on';
 if(!view) return authority ? {...legacy,workingSince:null,turn:'unknown',task:null,sessionAuthority:true}:legacy;
 return {...legacy,sessionViewV2:view,sessionAuthority:authority,
   ...(!authority && view.question ? {turn:'waiting',workingSince:null}:{}),
   ...(authority ? {turn:view.lifecycle==='working' ? 'working' : view.lifecycle==='waiting' ? 'waiting' : view.lifecycle==='finished' ? 'completed' : view.lifecycle,
   task:view.task?.text ?? null,workingSince:view.lifecycle==='working' ? legacy.workingSince : null} : {})};
}

/**
 * Claude keeps its own idle / busy / waiting status per running process. When it
 * is present it beats hook records and transcript guesses: a hook can be missed,
 * but this is the agent describing itself (2026-10-12: one live pane was waiting
 * on the operator while the phone said "working").
 */
export function applyVendorStatus(pane) {
  if(pane?.sessionViewV2?.question && pane.sessionViewV2.lifecycle==='waiting') return {...pane,turn:'waiting'};
  const status = pane?.vendorStatus?.status;
  if (!status) return pane;
  const turn = status === 'busy' ? 'working' : status === 'waiting' ? 'waiting' : pane.turn === 'working' || pane.turn === 'waiting' ? 'idle' : pane.turn;
  const live = pane.sessionAuthority && pane.sessionViewV2
    ? { sessionViewV2: { ...pane.sessionViewV2, lifecycle: status === 'busy' ? 'working' : status === 'waiting' ? 'waiting' : pane.sessionViewV2.lifecycle === 'working' || pane.sessionViewV2.lifecycle === 'waiting' ? 'finished' : pane.sessionViewV2.lifecycle } }
    : {};
  return { ...pane, ...live, turn, turnSource: 'agent' };
}

// Owner deadline: intervene within ten minutes, leaving time for the 30-second poll.
export const STALL_AFTER_MS = 9 * 60 * 1000;
/** How long a "working" agent has shown no sign of life, or 0. Waiting on the operator is never a stall. */
// Output or a correlated pending tool suppresses this silence diagnostic. Neither proves progress.
// Without positive activity, the record is only an inspection signal: it cannot prove a crash,
// completion, or permission to type, close or replace the agent.
export function stalledFor(pane, life, lastActiveAt, now = Date.now(), recordAt = 0) {
  if (pane.turn !== 'working') return 0;
  if(pane.pendingTools===true||life?.producing)return 0;
  if (recordAt > 0) {
    const quiet = now - Math.max(recordAt, Number(pane.updatedAt) || 0);
    return quiet >= STALL_AFTER_MS ? quiet : 0;
  }
  if (life.producing || !lastActiveAt) return 0;
  const quiet = now - lastActiveAt;
  return quiet >= STALL_AFTER_MS ? quiet : 0;
}

export function subscribeSessionEventHeads(listener,dir=statusDir()) {
 ensureHeadWatcher(dir);subscribers.add(listener);return ()=>subscribers.delete(listener);
}
