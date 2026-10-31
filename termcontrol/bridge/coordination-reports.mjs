import crypto from 'node:crypto';

export const REPORT_ORIGIN = Object.freeze({kind:'agent',id:'termfleet-repair',name:'TermFleet repair'});
export const HELD_REPORT_ERROR = 'Coordination returned an unchecked delivery report; it is held for verification.';
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const reference = value => typeof value === 'string' && value.length > 0 && value.length <= 128;
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const repairOrigin = row => row?.from?.kind === 'agent' && row.from.id === REPORT_ORIGIN.id && row.from.name === REPORT_ORIGIN.name;
export function reportDigest(report,text) {
 const {digest,...core}=report;
 return sha(JSON.stringify({report:core,text}));
}
export function makeCoordinationReport({botId,generationId,ownerMessageId,providerSessionId,coordinationTurnId,requestIds,requestBindings,since,finishedAt,stopId=null,source},text) {
 const report={version:1,kind:'held',reportId:crypto.randomUUID(),botId,generationId,provider:'codex',providerSessionId,
  ownerMessageId,coordinationTurnId,requestIds:[...requestIds],since,finishedAt,stopId,
  requestBindings:requestBindings.map(binding=>({...binding})),textSha256:sha(text),...(source?{source}:{})};
 report.digest=reportDigest(report,text);
 const row={role:'event',from:{...REPORT_ORIGIN},text,coordinationReport:report};
 if(!validCoordinationReport(row))throw Error('Invalid or oversized coordination report.');
 return row;
}
export function validCoordinationReport(row) {
 const r=row?.coordinationReport;
 return Boolean(row?.role==='event' && repairOrigin(row) && typeof row.text==='string' && row.text.trim()
  && Buffer.byteLength(row.text)<=32*1024 && !row.question && !row.checklist
  && r?.version===1 && r.kind==='held' && uuid(r.reportId) && reference(r.botId) && reference(r.generationId)
  && r.provider==='codex' && reference(r.providerSessionId) && reference(r.ownerMessageId) && uuid(r.coordinationTurnId)
  && Number.isSafeInteger(r.since) && r.since>=0 && Number.isSafeInteger(r.finishedAt) && r.finishedAt>=r.since
  && (r.stopId===null || reference(r.stopId)) && Array.isArray(r.requestIds) && r.requestIds.length>0 && r.requestIds.length<=32
  && r.requestIds.every(reference) && new Set(r.requestIds).size===r.requestIds.length
  && Array.isArray(r.requestBindings) && r.requestBindings.length===r.requestIds.length
  && r.requestBindings.every((b,i)=>b?.id===r.requestIds[i] && b.source===`bot:${r.botId}` && reference(b.msgId))
  && hex(r.textSha256) && r.textSha256===sha(row.text) && hex(r.digest) && r.digest===reportDigest(r,row.text));
}
