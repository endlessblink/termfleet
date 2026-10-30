import {createHash} from 'node:crypto';

export const questionTaskDigest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const own=row=>row?.role==='operator' && !row.from && !row.deleted && !row.cancelled && !row.replyTo && !row.goAhead && !row.listTo;
export function questionRowDigest(row){const {questionTaskBinding,...original}=row;return questionTaskDigest(original);}
export function questionTaskOrigins(claim){return claim.questionContinuation?.origins || claim.ownerBatch?.origins || null;}

// Canonical bot state owns this budget. Question text and caller input never mint it.
export function questionBudgetCurrent(bot,claim,now=Date.now()){
 const lineage=claim?.questionContinuation;
 const matches=Object.values(bot?.questionTaskBudgets||{}).filter(b=>b?.rootClaimId===claim?.claimId || b?.ownerClaimId===claim?.claimId || b?.id===lineage?.budgetId);
 if(!lineage && !matches.length)return true;
 if(matches.length!==1)return false;
 const b=matches[0],g=claim?.helperReturn;
 return b.version===1 && b.id===b.rootClaimId && b.state==='owned' && b.ownerClaimId===claim.claimId
  && b.generationId===bot.generationId && b.generationId===claim.generationId
  && b.expiresAt===g?.expiresAt && Number.isSafeInteger(b.expiresAt) && b.expiresAt>now
  && b.stopId===(bot.coordinationReportStopId??null)
  && equal(b.requestIds,claim.requestIds) && equal(b.providerSnapshot,g.providerSnapshot)
  && b.sessionId===g.sessionId && b.sessionId===bot.sessions?.codex
  && (!b.returnEventId || g.state!=='granted' && g.eventId===b.returnEventId)
  && (!lineage || lineage.version===1 && b.rootClaimId===lineage.rootClaimId
    && equal(b.transition,lineage) && equal(b.origins,lineage.origins));
}

/** Exact answer is a fence/parameter, not an additional executable request. */
export function questionContinuationCurrent(bot,claim,messages,now=Date.now()){
 if(!questionBudgetCurrent(bot,claim,now))return false;
 const c=claim?.questionContinuation;if(!c)return true;
 const budget=bot.questionTaskBudgets?.[c.budgetId];
 const qs=messages.filter(r=>r.id===c.questionId),as=messages.filter(r=>r.id===c.answerId);
 if(qs.length!==1 || as.length!==1)return false;
 const q=qs[0],a=as[0],binding=q.questionTaskBinding;
 if(q.role!=='bot' || !q.question || q.side || q.from || q.deleted || q.duplicate
  || !binding || questionTaskDigest(binding)!==c.bindingDigest
  || questionRowDigest(q)!==binding.questionSha256
  || binding.version!==1 || binding.budgetId!==c.budgetId || binding.rootClaimId!==c.rootClaimId
  || binding.generationId!==claim.generationId || binding.expiresAt!==claim.helperReturn.expiresAt || binding.stopId!==budget.stopId
  || !equal(binding.requestIds,claim.requestIds) || !equal(binding.origins,c.origins)
  || !equal(binding.providerSnapshot,claim.helperReturn.providerSnapshot) || binding.sessionId!==claim.helperReturn.sessionId
  || budget.transition?.questionId!==q.id || !own(a) || a.id!==claim.messageId || a.answerTo!==q.id
  || questionTaskDigest(a)!==c.answerSha256 || messages.findLast(r=>r.role==='operator')?.id!==a.id)return false;
 const parameters=c.parameters;
 if(!Array.isArray(parameters) || !parameters.length || parameters.length>32
  || !equal(parameters.slice(0,-1),binding.parameters || [])
  || !equal(parameters.at(-1),{questionId:q.id,bindingDigest:c.bindingDigest,answerId:a.id,answerSha256:c.answerSha256}))return false;
 let previousAnswer=null;
 for(const [index,p] of parameters.entries()){
  const questions=messages.filter(r=>r.id===p.questionId),answers=messages.filter(r=>r.id===p.answerId);
  if(questions.length!==1 || answers.length!==1)return false;
  const card=questions[0],answer=answers[0],b=card.questionTaskBinding;
  if(card.role!=='bot' || !card.question || card.side || card.from || card.deleted || card.duplicate || !own(answer)
   || !b || questionTaskDigest(b)!==p.bindingDigest || questionRowDigest(card)!==b.questionSha256
   || questionTaskDigest(answer)!==p.answerSha256 || answer.answerTo!==card.id
   || b.rootClaimId!==c.rootClaimId || b.budgetId!==c.budgetId || b.expiresAt!==claim.helperReturn.expiresAt
   || !equal(b.requestIds,claim.requestIds) || !equal(b.origins,c.origins)
   || !equal(b.parameters || [],parameters.slice(0,index))
   || previousAnswer && b.sourceMessageId!==previousAnswer)return false;
  const choice=answer.questionAnswer;
  if(choice?.kind==='choice'){
   const n=card.question.options?.findIndex((_v,i)=>choice.optionId===`${card.id}:${i}`);
   if(n<0 || answer.text!==card.question.options[n])return false;
  }else if(choice?.kind!=='text' || typeof answer.text!=='string' || !answer.text.trim())return false;
  previousAnswer=answer.id;
 }
 const answer=a.questionAnswer;
 if(answer?.kind==='choice'){
  const index=q.question.options?.findIndex((_v,i)=>answer.optionId===`${q.id}:${i}`);
  if(index<0 || a.text!==q.question.options[index])return false;
 }else if(answer?.kind!=='text' || typeof a.text!=='string' || !a.text.trim())return false;
 const qi=messages.indexOf(q),ai=messages.indexOf(a),source=messages.findIndex(r=>r.id===binding.sourceMessageId);
 if(source<0 || qi<=source || ai<=qi || messages.slice(source+1,ai).some(r=>r.role==='operator')
  || messages.slice(qi+1).some(r=>r.role==='question-resolution' && r.questionId===q.id))return false;
 const ids=[];
 if(!Array.isArray(c.origins)||!c.origins.length)return false;
 for(const origin of c.origins){
  const rows=messages.filter(r=>r.id===origin.messageId);
  if(rows.length!==1 || !own(rows[0]) || questionTaskDigest(rows[0])!==origin.messageSha256
    || !Array.isArray(origin.requestIds) || !origin.requestIds.length)return false;
  ids.push(...origin.requestIds);
 }
 return equal(ids,claim.requestIds) && new Set(ids).size===ids.length;
}
