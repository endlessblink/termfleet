// A scoped completion boundary, not a classifier of repair intent or an attestor of prose.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { fixProofDecision, markerFile, proofBinding } from './fix-proof.mjs';
import { defaultDeployedReplyProducers } from './deployed-reply-producer.mjs';

export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const text = (value) => typeof value === 'string' && value.trim().length > 0;
const hash = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const revision = (value) => typeof value === 'string' && /^[a-f0-9]{40,64}$/.test(value);

export function normalizeRepairEvent(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { phase: 'unknown', tool: '', args: {} };
  const event = payload.hook_event_name ?? payload.hookEventName ?? payload.type;
  const phase = ['PostToolUse', 'tool.execute.after'].includes(event) ? 'after' : ['Stop', 'session.idle'].includes(event) ? 'stop' : event === undefined || ['PreToolUse', 'tool.execute.before'].includes(event) ? 'before' : 'unknown';
  const tool = String(payload.tool_name ?? payload.toolName ?? payload.tool ?? payload.input?.tool ?? '').split(/__|\./).at(-1).toLowerCase();
  const args = payload.tool_input ?? payload.toolInput ?? payload.output?.args ?? payload.input?.args ?? payload.input ?? {};
  return { phase, tool, args: args && typeof args === 'object' ? args : {}, sessionId: payload.session_id ?? payload.sessionId ?? payload.input?.sessionID, repo: payload.cwd ?? payload.directory };
}

export function isCompletion(event) {
  if (event.phase !== 'before') return false;
  const plan = event.tool === 'todowrite' ? event.args.todos : event.tool === 'update_plan' ? event.args.plan : null;
  if (Array.isArray(plan) && plan.length) return plan.every(item => ['complete', 'completed', 'done'].includes(item?.status));
  if (event.tool === 'codex_goals_stop_goal' || event.tool === 'stop_goal') return event.args.outcome === 'complete';
  return (['update_goal', 'taskupdate', 'task_update', 'update_task'].includes(event.tool) && ['complete', 'completed', 'done'].includes(event.args.status)) || ['task_complete', 'complete_task', 'repair_completion'].includes(event.tool);
}

export function repairScopeFile(sessionId, directory = process.env.TERMFLEET_RELIABILITY_DIR || path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'termfleet/reliability')) {
  if (!text(sessionId)) return null;
  return path.join(directory, `${digest(sessionId)}.repair.json`);
}

export function readRepairScope({ sessionId, repo }, { directory, read = (file) => fs.readFileSync(file, 'utf8'), list = (dir) => fs.readdirSync(dir) } = {}) {
  const file = repairScopeFile(sessionId, directory);
  if (!file) return null;
  let context;
  try { context = JSON.parse(read(file)); } catch (error) { return error.code === 'ENOENT' ? null : { error: 'registered repair context is unreadable' }; }
  if (context?.version !== 1 || context.kind !== 'repair' || !text(context.requestId) || context.sessionId !== sessionId || !path.isAbsolute(context.repo || '') || !repo || path.resolve(context.repo) !== path.resolve(repo)) return { error: 'registered repair context does not match this session and repository' };
  const contexts = new Map([[context.requestId, context]]);
  if (context.registeredRequestIds !== undefined) {
    if (!Array.isArray(context.registeredRequestIds) || !context.registeredRequestIds.includes(context.requestId) || context.registeredRequestIds.some(id => !text(id))) return {error:'registered repair request index is invalid'};
    for (const requestId of context.registeredRequestIds) {
      let candidate;
      try { candidate=JSON.parse(read(path.join(path.dirname(file),`request-${digest(requestId)}.json`))); }
      catch { return {error:`registered repair ${requestId} is missing or unreadable`}; }
      if(candidate?.version!==1 || candidate.kind!=='repair' || candidate.requestId!==requestId || candidate.sessionId!==sessionId || candidate.repo!==context.repo) return {error:`registered repair ${requestId} does not match its owning session and repository`};
      contexts.set(requestId,candidate);
    }
    return {context,contexts:[...contexts.values()]};
  }
  // Cause registration keeps one durable record per request, so a later cause
  // cannot hide an older outstanding repair in this same conversation.
  let names;
  try { names = list(path.dirname(file)); } catch (error) { if (error.code !== 'ENOENT') return {error:'registered repair index is unreadable'}; names=[]; }
  for (const name of names) {
    if (!/^request-[a-f0-9]{64}\.json$/.test(name)) continue;
    let candidate;
    try { candidate = JSON.parse(read(path.join(path.dirname(file), name))); } catch { continue; }
    if (candidate?.sessionId === sessionId && candidate.repo === context.repo && candidate.kind === 'repair') contexts.set(candidate.requestId, candidate);
  }
  return { context, contexts: [...contexts.values()] };
}

function verifyRegression(context) {
  try {
    const receipt = JSON.parse(fs.readFileSync(markerFile(context.revision), 'utf8'));
    const binding = proofBinding({ repo: context.repo, headSha: context.revision, liveSha: context.baseRevision, test: receipt.test });
    // Even a non-code repair must provide a regression receipt; no-code bypass is not proof.
    if (receipt.version !== 1 || receipt.stage !== 'regression' || !binding.changedFiles.length) return false;
    const result = fixProofDecision({ repo: context.repo, headSha: context.revision, liveSha: context.baseRevision, changedFiles: binding.changedFiles });
    return result.ok && result.why !== 'no code changed';
  } catch { return false; }
}

export function repairCompletionDecision(context, { read = (file) => fs.readFileSync(file), regression = verifyRegression, producers = defaultDeployedReplyProducers, deadline = Date.now() + 10000 } = {}) {
  const gaps = [];
  if (Date.now() >= deadline) return {allow:false,state:'unverified',gaps:['completion evidence deadline expired']};
  if (context?.version !== 1 || context.kind !== 'repair' || !text(context.requestId) || !text(context.sessionId) || !path.isAbsolute(context.repo || '')) return { allow: false, state: 'unverified', gaps: ['invalid repair identity'] };
  if (!revision(context.revision) || !revision(context.baseRevision)) gaps.push('exact source revisions');
  if (!text(context.cause?.failedRule) || !text(context.cause?.replacementRule)) gaps.push('cause and replacement rule');
  const inspect = (reference, label) => {
    if (!path.isAbsolute(reference?.path || '') || !hash(reference?.sha256)) { gaps.push(label); return null; }
    try { const bytes = read(reference.path); if (digest(bytes) !== reference.sha256) throw new Error('digest mismatch'); return bytes; } catch { gaps.push(label); return null; }
  };
  inspect(context.reproduction, 'reproduction evidence');
  inspect(context.artifact, 'built artifact');
  inspect(context.environment, 'target environment evidence');
  inspect(context.behavior?.evidence, 'behavior evidence');
  if (!text(context.behavior?.contract)) gaps.push('behavior contract');
  if (!text(context.environment?.id) || !hash(context.environment?.sha256)) gaps.push('target environment identity');
  if (!regression(context)) gaps.push('producer-bound red and green regression');
  const bytes = inspect(context.delivered, 'delivered E2E evidence');
  if (bytes) {
    try {
      const receipt = JSON.parse(bytes.toString());
      const expected = { requestId: context.requestId, sessionId: context.sessionId, revision: context.revision, artifactSha256: context.artifact?.sha256, environmentId: context.environment?.id, environmentSha256: context.environment?.sha256 };
      const bindingsMatch = Object.entries(expected).every(([key, value]) => receipt[key] === value);
      // Arbitrary JSON, a producer name, or passed:true cannot attest a delivered result.
      // Only application-owned adapters can reread independently produced observations.
      const adapter = Object.hasOwn(producers, receipt.producer) ? producers[receipt.producer] : null;
      if (receipt.version !== 1 || receipt.stage !== 'delivered-e2e' || !bindingsMatch || typeof adapter !== 'function' || (gaps.length === 0 && (Date.now() >= deadline || adapter({ receipt, context, deadline }) !== true))) gaps.push('independent delivered E2E producer verification');
    } catch { gaps.push('independent delivered E2E producer verification'); }
  }
  return { allow: gaps.length === 0, state: gaps.length ? 'unverified' : 'verified', gaps };
}

export function providerRepairDecision(payload, { scope, ...checks } = {}) {
  const deadline = Date.now() + 10000;
  const event = normalizeRepairEvent(payload);
  if (!isCompletion(event)) return { allow: true, state: 'ordinary', gaps: [] };
  const active = scope === undefined ? readRepairScope(event) : scope;
  if (!active) return { allow: true, state: 'unscoped', gaps: [] };
  if (active.error) return { allow: false, state: 'unverified', gaps: [active.error] };
  const contexts = (active.contexts || [active.context]).filter(context => !(context.producer?.kind === 'termfleet-plan-cause' && context.lifecycle?.state === 'owner-confirmed'));
  const taskTools = ['taskupdate','task_update','update_task','task_complete','complete_task'];
  const relevant = taskTools.includes(event.tool)
    ? contexts.filter(context => String(context.producer?.task) === String(event.args.taskId ?? event.args.task_id ?? event.args.id ?? ''))
    : contexts;
  if (!relevant.length) return { allow: true, state: 'ordinary', gaps: [] };
  const gaps = relevant.flatMap(context => repairCompletionDecision(context, { ...checks, deadline }).gaps.map(gap => `${context.requestId}: ${gap}`));
  return { allow: gaps.length === 0, state: gaps.length ? 'unverified' : 'verified', gaps };
}

export const reliabilityCoverage = (provider) => ({
  provider, version: 1, scopedStructuredCompletion: 'executable',
  afterTool: 'observational', stop: 'nonblocking', freeTextCompletion: 'unverified',
  repairIntentRegistration: 'canonical-owner-intake-and-cause', independentDeliveredProducer: 'unverified',
  liveProviderExecution: 'unverified',
});
