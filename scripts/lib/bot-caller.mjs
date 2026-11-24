import { overlayProviderFields } from '../../termcontrol/bridge/provider-state.mjs';
import { readBotState } from '../../termcontrol/bridge/bot-stores.mjs';
import { chatStore, onRecord } from '../../termcontrol/bridge/chat-store.mjs';
import {findOwnerWords} from '../../termcontrol/bridge/owner-words.mjs';
import {questionContinuationCurrent} from './question-task-binding.mjs';
import { assignmentClaim, assignmentAcknowledged } from './owner-assignment.mjs';
// Cooperative attribution, not isolation against code running as the same Unix user.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

export const BOT_CALLER_TOKEN_ENV = 'TERMFLEET_BOT_CALLER_TOKEN';
const TTL_MS = 24 * 60 * 60 * 1000;
const fail = () => { throw new Error('Bot caller context is missing, invalid, expired, or contradicts this command.'); };
export const botCallerReceiptDirectory = (options={}) => options.base ?? path.join(os.userInfo().homedir, '.termfleet-bot-callers');
const baseDir = botCallerReceiptDirectory;
const clock = (options) => typeof options.now === 'function' ? options.now() : options.now ?? Date.now();
const value = (input) => typeof input === 'string' ? input.trim() : '';
const uuid = (input) => typeof input === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input);
export const validCoordinationRequestIds = ids => Array.isArray(ids) && ids.length > 0 && ids.length <= 100
  && ids.every(id => typeof id === 'string' && /^R-\d+$/.test(id)) && new Set(ids).size === ids.length;
export const validCoordinationScope = scope => scope && Object.keys(scope).length === 3
  && validCoordinationRequestIds(scope.requestIds) && uuid(scope.coordinationTurnId)
  && typeof scope.ownerMessageId === 'string' && scope.ownerMessageId.length > 0;
export const validWorkflowScope = scope => scope && Object.keys(scope).length === 4
  && ['agent-task-v1','owner-request-v1'].includes(scope.kind) && uuid(scope.claimId)
  && typeof scope.originMessageId === 'string' && scope.originMessageId.length > 0
  && (scope.kind === 'agent-task-v1' ? Array.isArray(scope.requestIds) && scope.requestIds.length === 0 : validCoordinationRequestIds(scope.requestIds));

/** A fresh owner intake keeps its configured and active routes; no provider change is granted. */
export function ownerProviderSnapshotCurrent(bot, grant) {
  const snapshot=grant?.providerSnapshot;
  return snapshot && Object.keys(snapshot).length===3
    && ['claude','codex'].includes(snapshot.configuredProvider) && snapshot.activeProvider==='codex'
    && (snapshot.fallback===null || ['claude','codex'].includes(snapshot.fallback) && snapshot.fallback!==snapshot.configuredProvider)
    && bot?.provider===snapshot.configuredProvider && bot.active===snapshot.activeProvider && bot.fallback===snapshot.fallback
    && grant.provider==='codex' && (grant.sessionId===null || typeof grant.sessionId==='string' && grant.sessionId.length>0)
    && (bot.sessions?.codex ?? null)===grant.sessionId;
}

/** Exact host-sealed origins; the last origin is a fence, never ownership of the other items. */
export function ownerBatchCurrent(claim,messages,{allowLaterOwner=false}={}) {
 const batch=claim?.ownerBatch;
 if(!batch)return false;
 if(batch.version!==1 || batch.anchorMessageId!==claim.messageId || !Array.isArray(batch.origins)
  || !batch.origins.length || batch.origins.length>32 || !Array.isArray(messages))return false;
 const ids=[],origins=[],indices=[];
 for(const origin of batch.origins){
  if(!origin || typeof origin.messageId!=='string' || !/^[a-f0-9]{64}$/.test(origin.messageSha256||'')
   || !validCoordinationRequestIds(origin.requestIds) || origins.includes(origin.messageId))return false;
  const found=messages.map((row,index)=>({row,index})).filter(x=>x.row.id===origin.messageId);
  if(found.length!==1 || found[0].row.role!=='operator' || found[0].row.from || found[0].row.deleted
   || createHash('sha256').update(JSON.stringify(found[0].row)).digest('hex')!==origin.messageSha256)return false;
  origins.push(origin.messageId);indices.push(found[0].index);ids.push(...origin.requestIds);
 }
 return batch.anchorMessageId===origins.at(-1) && validCoordinationRequestIds(ids)
  && JSON.stringify(ids)===JSON.stringify(claim.requestIds)
  && indices.every((index,n)=>n===0 || index>indices[n-1])
  && JSON.stringify(messages.slice(indices[0],indices.at(-1)+1).filter(row=>row.role==='operator').map(row=>row.id))===JSON.stringify(origins)
  && (allowLaterOwner || messages.findLast(row=>row.role==='operator')?.id===batch.anchorMessageId);
}

/** Receipt scope is host recorded; text and caller environment cannot create it. */
export function workflowScopeCurrent(record, bot, messages, options = {}) {
  const scope=record.workflowScope,owner=scope?.kind==='owner-request-v1',assignmentId=owner ? bot?.inflight?.ownerAssignmentId : null,claim=owner?(assignmentId ? assignmentClaim(bot,assignmentId) : bot?.ownerTaskReturn):bot?.agentTask;
  if (!validWorkflowScope(scope) || bot?.id!==record.id || bot.generationId!==record.generationId
    || bot.active!==record.provider || (owner ? !ownerProviderSnapshotCurrent(bot,claim?.helperReturn) : bot.provider!==record.provider) || bot.paused===true
    || bot.inflight?.issuingTurnId!==record.issuingTurnId
    || JSON.stringify(bot.inflight?.workflowScope)!==JSON.stringify(scope)
    || claim?.version!==1 || claim?.claimId!==scope.claimId || claim.messageId!==scope.originMessageId || claim.generationId!==record.generationId) return false;
  const original=messages.filter(row=>row.id===scope.originMessageId);
  if(original.length!==1) return false;
  if(owner){
    if(record.sessionId!==claim.helperReturn.sessionId || !questionContinuationCurrent(bot,claim,messages))return false;
    for(const parameter of claim.questionContinuation?.parameters || []){
      const row=messages.find(r=>r.id===parameter.answerId),signed=findOwnerWords(parameter.answerId,options.ownerWordsBase?{base:options.ownerWordsBase}:{});
      if(!row || !signed || signed.botId!==bot.id || signed.at!==row.at || signed.text!==row.text)return false;
    }
    if(original[0].role!=='operator' || original[0].from || original[0].deleted
      || claim.ownerBatch && !ownerBatchCurrent(claim,messages,{allowLaterOwner:Boolean(assignmentId)})
      || (assignmentId ? assignmentId!==scope.claimId || !assignmentAcknowledged(bot,assignmentId,messages) : messages.findLast(row=>row.role==='operator')?.id!==scope.originMessageId)
      || JSON.stringify(claim.requestIds)!==JSON.stringify(scope.requestIds))return false;
  }else if(original[0].role!=='event' || original[0].agentTask!==true || original[0].from?.kind!=='agent' || original[0].from?.id!=='termfleet-repair' || original[0].from?.name!=='TermFleet repair'
    || messages.some(row=>row.role==='operator'))return false;
  if(bot.inflight.returnEventId) return (!owner || Boolean(claim.helperReturn?.sessionId)) && bot.inflight.agentTask===true && bot.inflight.agentTaskClaimId===scope.claimId
    && claim.state==='produced-unverified' && claim.helperReturn?.state==='claimed'
    && claim.helperReturn.eventId===bot.inflight.returnEventId
    && claim.helperReturn.originMessageId===scope.originMessageId && claim.helperReturn.generationId===record.generationId
    && claim.helperReturn.provider===record.provider && Number.isSafeInteger(claim.helperReturn.expiresAt) && claim.helperReturn.expiresAt>Date.now();
  return owner ? claim.state==='executing' && claim.helperReturn?.state==='granted' && claim.helperReturn.issuingTurnId===record.issuingTurnId : bot.inflight.agentTask===true && bot.inflight.agentTaskClaimId===scope.claimId && claim.state==='accepted';
}

const receiptPath = (base, token) => path.join(base, `${createHash('sha256').update(token).digest('hex')}.json`);

function checkStat(stat, directory = false) {
  if (stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile())
    || stat.uid !== os.userInfo().uid || (stat.mode & 0o777) !== (directory ? 0o700 : 0o600)
    || (!directory && stat.nlink !== 1)) fail();
}

function checkDirectory(base, create = false) {
  if (create) {
    try { fs.mkdirSync(base, { mode: 0o700 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  checkStat(fs.lstatSync(base), true);
}

function validRecord(record) {
  return record && ((record.version === 1 && record.generationId === undefined && record.issuingTurnId === undefined)
      || (record.version === 2 && record.coordinationScope === undefined && uuid(record.generationId) && uuid(record.issuingTurnId))
      || (record.version === 3 && uuid(record.generationId) && uuid(record.issuingTurnId) && validCoordinationScope(record.coordinationScope))
      || (record.version === 4 && record.coordinationScope === undefined && uuid(record.generationId) && uuid(record.issuingTurnId) && validWorkflowScope(record.workflowScope)))
    && (record.version === 4 || record.workflowScope === undefined)
    && (record.version !== 1 || record.coordinationScope === undefined)
    && typeof record.id === 'string' && /^[0-9a-f]{12}$/.test(record.id)
    && typeof record.name === 'string' && record.name.trim().length > 0
    && typeof record.botFolder === 'string' && path.isAbsolute(record.botFolder) && !record.botFolder.includes('\0')
    && ['codex', 'claude'].includes(record.provider)
    && (record.sessionId === null || (typeof record.sessionId === 'string' && record.sessionId.length > 0))
    && Number.isFinite(record.expiresAt);
}

function readReceipt(base, file) {
  checkDirectory(base);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    checkStat(fs.fstatSync(fd));
    const record = JSON.parse(fs.readFileSync(fd, 'utf8'));
    if (!validRecord(record)) fail();
    return record;
  } finally { fs.closeSync(fd); }
}

/** Test options are explicit arguments, never values read from caller environment. */
export function issueBotCaller({ id, name, provider, botFolder, sessionId = null, generationId, issuingTurnId, coordinationScope, workflowScope }, options = {}) {
  const ttlMs = options.ttlMs ?? TTL_MS;
  if (!(Number.isFinite(ttlMs) && ttlMs > 0)) fail();
  const attributed = generationId !== undefined || issuingTurnId !== undefined;
  const record = { version: workflowScope !== undefined ? 4 : coordinationScope !== undefined ? 3 : attributed ? 2 : 1, id, name, provider, botFolder, sessionId, expiresAt: clock(options) + ttlMs,
    ...(attributed ? { generationId, issuingTurnId } : {}), ...(coordinationScope !== undefined ? { coordinationScope: structuredClone(coordinationScope) } : {}), ...(workflowScope !== undefined ? {workflowScope:structuredClone(workflowScope)} : {}) };
  if (!validRecord(record)) fail();
  const base = baseDir(options), token = randomBytes(32).toString('hex');
  const file = receiptPath(base, token);
  checkDirectory(base, true);
  fs.writeFileSync(file, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
  let revoked = false;
  return {
    token,
    updateSession(nextSessionId) {
      if (revoked || !value(nextSessionId)) fail();
      readReceipt(base, file);
      record.sessionId = value(nextSessionId);
      const temporary = `${file}.${randomBytes(8).toString('hex')}.tmp`;
      try {
        fs.writeFileSync(temporary, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
        fs.renameSync(temporary, file);
      } finally { try { fs.unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
    },
    revoke() {
      if (revoked) return;
      checkDirectory(base);
      try { fs.unlinkSync(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      revoked = true;
    },
  };
}

export function resolveBotCaller(env = process.env, options = {}) {
  const token = value(env[BOT_CALLER_TOKEN_ENV]);
  const id = value(env.TERMFLEET_BOT_ID), name = value(env.TERMFLEET_BOT_NAME);
  if (!token && !id && !name) return null;
  try {
    if (!/^[0-9a-f]{64}$/.test(token) || value(env.TERMFLEET_PANE_ID)) fail();
    const base = baseDir(options);
    let record = readReceipt(base, receiptPath(base, token));
    if (record.expiresAt <= clock(options) || (id && id !== record.id) || (name && name !== record.name)) fail();
    if (record.version === 3) {
      const bot = readBotCallerState(record.botFolder);
      const messages = readBotCallerMessages(record.botFolder);
      if (bot.id !== record.id || bot.generationId !== record.generationId || (bot.active || bot.provider) !== record.provider
        || bot.inflight?.coordination !== true || bot.inflight.issuingTurnId !== record.issuingTurnId
        || JSON.stringify(bot.inflight.coordinationScope) !== JSON.stringify(record.coordinationScope)
        || messages.findLast(message => message.role === 'operator')?.id !== record.coordinationScope.ownerMessageId) fail();
    }
    if(record.version===4) {
      const bot=readBotCallerState(record.botFolder),messages=readBotCallerMessages(record.botFolder);
      const claim=bot.ownerTaskReturn,grant=claim?.helperReturn;
      // The host binds its first session before replacing this receipt. Derive
      // only that monotonic binding for the exact original live owner turn;
      // every existing scope check still applies to the effective identity.
      if(record.sessionId===null && record.workflowScope?.kind==='owner-request-v1'
        && !bot.inflight?.returnEventId && !bot.inflight?.ownerAssignmentId
        && claim?.state==='executing' && grant?.state==='granted'
        && typeof grant.sessionId==='string' && grant.sessionId.length>0) {
        record={...record,sessionId:grant.sessionId};
      }
      if(!workflowScopeCurrent(record,bot,messages,options))fail();
    }
    for (const key of ['CODEX_THREAD_ID', 'CODEX_SESSION_ID']) {
      if (value(env[key]) && (record.provider !== 'codex' || value(env[key]) !== record.sessionId)) fail();
    }
    return { kind: 'bot', botId: record.id, id: record.id, name: record.name, provider: record.provider, botFolder: record.botFolder, sessionId: record.sessionId, paneId: undefined,
      ...(record.version >= 2 ? { generationId: record.generationId, issuingTurnId: record.issuingTurnId,
        callerReceiptRef: createHash('sha256').update(token).digest('hex') } : {}),
      ...(record.version === 3 ? { coordinationScope: structuredClone(record.coordinationScope) } : {}),
      ...(record.version === 4 ? {workflowScope:structuredClone(record.workflowScope)} : {}) };
  } catch { return fail(); }
}

function readBotCallerFile(folder, name) {
  const fd = fs.openSync(path.join(folder, name), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > 64 * 1024 * 1024) fail();
    return fs.readFileSync(fd, 'utf8');
  } finally { fs.closeSync(fd); }
}
// S2.24: the bot's stores are joined through the same guarded file reader; a state that cannot be read as one snapshot is refused.
const readBotCallerStore = folder => name => { try { return readBotCallerFile(folder, name); } catch (error) { if (error?.code === 'ENOENT') return null; throw error; } };
export const readBotCallerState = folder => overlayProviderFields(readBotState(folder, { read: readBotCallerStore(folder), strict: true }), folder);
export const readBotCallerMessages = folder => (onRecord(folder) ? chatStore(folder).strictText() : readBotCallerFile(folder, 'chat.jsonl')).split('\n').filter(Boolean).map(line => JSON.parse(line));
