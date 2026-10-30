import {questionBudgetCurrent} from './question-task-binding.mjs';
import { createHash } from 'node:crypto';

// Identity is sealed once from an already admitted, unspent owner return.
// A later acknowledgment gates that same return; it never supplies authority.
export const assignmentDigest = core => createHash('sha256').update(JSON.stringify(core)).digest('hex');
export function assignmentClaim(bot, assignmentId) {
 const record=bot?.ownerAssignments?.[assignmentId],core=record?.core,claim=record?.claim,grant=claim?.helperReturn;
 if(!questionBudgetCurrent(bot,claim) || record?.version!==1 || !core || record.coreSha256!==assignmentDigest(core) || core.claimId!==assignmentId
  || claim?.claimId!==assignmentId || claim.taskAssignmentVersion!==1 || claim.version!==1
  || claim.messageId!==core.messageId || claim.generationId!==core.generationId
  || JSON.stringify(claim.requestIds)!==JSON.stringify(core.requestIds)
  || JSON.stringify(claim.ownerBatch??null)!==JSON.stringify(core.ownerBatch??null)
  || JSON.stringify(claim.questionContinuation??null)!==JSON.stringify(core.questionContinuation??null)
  || grant?.originMessageId!==core.messageId || grant.generationId!==core.generationId
  || grant.issuingTurnId!==core.issuingTurnId || grant.sessionId!==core.sessionId
  || grant.expiresAt!==core.expiresAt || JSON.stringify(grant.providerSnapshot)!==JSON.stringify(core.providerSnapshot))return null;
 return claim;
}
export function assignmentAcknowledged(bot, assignmentId, messages) {
 const claim=assignmentClaim(bot,assignmentId),ack=bot?.ownerAssignments?.[assignmentId]?.ack;
 return Boolean(claim && ack?.state==='armed' && ack.generationId===bot.generationId
  && typeof ack.turnId==='string' && ack.turnId && ack.ownerMessageId!==claim.messageId
  && messages.filter(row=>row.id===ack.ownerMessageId && row.role==='operator' && !row.from && !row.deleted).length===1
  && assignmentDigest(messages.find(row=>row.id===ack.ownerMessageId))===ack.ownerDigest
  && messages.findLast(row=>row.role==='operator')?.id===ack.ownerMessageId);
}
