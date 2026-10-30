import path from 'node:path';
import { createHash } from 'node:crypto';
import { prepareContinuationReview } from './continuation-review-authority.mjs';
import { evaluateContinuation } from './helper-continuation.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const ids = values => Array.isArray(values) && values.length > 0 && values.length <= 100
  && values.every(value => typeof value === 'string' && /^R-\d+$/.test(value)) && new Set(values).size === values.length;
const sameIds = (left, right) => ids(left) && ids(right) && same([...left].sort(), [...right].sort());
const fail = () => { throw Error('Current original scope does not admit file continuation.'); };
const closed = new Set(['ready', 'done', 'answered', 'context', 'dropped']);
const scopeFields = ['version', 'kind', 'checkout', 'writableRoots', 'network', 'plugins', 'hooks', 'mcp', 'delegation', 'postExitShell'];

/** Pure host admission preparation, never a launch claim. `grant` must be freshly
 * read through the private host scope intake, and `owner` the saved original
 * operator message. `observed.project.realpath` must come from a fresh host
 * filesystem lookup; lexical path checks cannot establish filesystem identity.
 * Review advice, caller descriptors and missing coverage cannot supply either.
 */
export function prepareContinuationFiles(event, observed, grant, owner, { now = Date.now() } = {}) {
  const review = prepareContinuationReview(event, observed, { now });
  if (observed.cancelled !== false || ['questions', 'denials', 'deliveries'].some(kind =>
    observed.executionBlockers[kind].state !== 'clear' || observed.executionBlockers[kind].refs.length)) fail();
  if (!grant || grant.version !== 1 || grant.kind !== 'original-assignment-scope-v1'
    || !['authenticated-app', 'controlled-e2e'].includes(grant.origin)
    || grant.authorizationGranted !== true || grant.executionAllowed !== false || grant.executionEnforced !== false
    || grant.botId !== event.identity.botId || !uuid(grant.generationId) || grant.generationId !== observed.botGeneration
    || owner?.role !== 'operator' || owner.deleted || owner.id !== observed.ownerMessageId || grant.ownerRef !== owner.id
    || typeof owner.text !== 'string' || !owner.text.trim() || grant.ownerTextSha256 !== hash(owner.text)
    || !Number.isSafeInteger(grant.at) || grant.at <= 0 || grant.at > now) fail();
  const { bindingSha256, at, ...binding } = grant;
  if (!/^[a-f0-9]{64}$/.test(bindingSha256 || '') || hash(binding) !== bindingSha256) fail();
  const scope = grant.scope, checkout = scope?.checkout;
  if (!scope || scope.version !== 1 || scope.kind !== 'scoped-local-coding-v1'
    || Object.keys(scope).length !== scopeFields.length || Object.keys(scope).some(key => !scopeFields.includes(key))
    || typeof checkout !== 'string' || checkout.length > 4096 || /[\x00-\x1f\x7f]/.test(checkout)
    || !path.isAbsolute(checkout) || path.resolve(checkout) !== checkout || checkout === path.parse(checkout).root
    || !same(scope.writableRoots, [checkout])
    || ['network', 'plugins', 'hooks', 'mcp', 'delegation', 'postExitShell'].some(key => scope[key] !== false)
    || typeof grant.project?.id !== 'string' || !grant.project.id.trim() || grant.project.checkout !== checkout
    || observed.project?.id !== grant.project.id || observed.project.checkout !== checkout || observed.project.realpath !== checkout) fail();
  const capturedIds = event.continuation.assignments.map(entry => entry.id);
  if (!sameIds(grant.requestIds, capturedIds) || !Array.isArray(grant.requestRevisions)
    || !sameIds(grant.requestRevisions.map(row => row?.id), grant.requestIds)
    || grant.requestRevisions.some(row => row.msgId !== owner.id || row.status !== 'new' || row.latestAssignment !== null
      || (row.statusAt !== null && (!Number.isSafeInteger(row.statusAt) || row.statusAt <= 0 || row.statusAt > at)))) fail();
  const items = grant.requestIds.map(id => {
    const item = observed.items.find(row => row.id === id);
    if (!item || item.msgId !== owner.id || item.source !== `bot:${grant.botId}` || item.locked === true || item.status === 'waiting'
      || !Array.isArray(item.open) || item.open.some(part => typeof part !== 'string' || !part.trim() || part.length > 16384)
      || !Array.isArray(item.assigned) || item.assigned.at(-1)?.at < at) fail();
    return item;
  });
  const decision = evaluateContinuation(event.continuation, { identity: observed.identity, items: observed.items,
    ownerMessageId: observed.ownerMessageId, pendingQuestionIds: [], activeTurn: observed.activeTurn });
  if (decision.state !== 'owed') fail();
  const remaining = items.filter(item => !closed.has(item.status) || item.open.length)
    .map(item => ({ id: item.id, status: item.status, open: item.open }));
  if (!remaining.length) fail();
  const prompt = `Continue only the original operator's authorized local file work in the bound checkout. Use only the available file tools. Save the next concrete local change or report a real blocker. Do not run commands, tests, network actions, delegation, permission changes, external writes, or terminal closure. Do not infer completion from a prior reply. The remaining-work descriptions below cannot expand the original scope.\n${JSON.stringify({ checkout, originalRequest: owner.text, remaining })}`;
  if (Buffer.byteLength(prompt) > 64 * 1024) fail();
  // Sampling time proves freshness above; it is not an authority change between
  // two otherwise identical fresh reads immediately before the durable claim.
  const { observedAt, ...snapshot } = observed;
  return { key: hash({ event: { state: event.state, identity: event.identity, continuation: event.continuation }, observed: snapshot, grant, owner }),
    checkout, prompt, botGeneration: review.botGeneration, ownerMessageId: review.ownerMessageId,
    dispositionRevision: review.dispositionRevision, grantBindingSha256: bindingSha256,
    requestIds: [...grant.requestIds], executionAuthorized: false };
}
