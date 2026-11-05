import {assignmentDigest} from '../../scripts/lib/owner-assignment.mjs';

export const ownerReportAssignmentBy=a=>`bot:${a.botId}:owner-dispatch:${a.claimId}`;
export const ownerReportSourceBinding=(items,ids)=>({version:1,statuses:Object.fromEntries(ids.map(id=>[id,items.get(id).status]))});

/** Preserve the whole request scope/history, subtracting only this host's own
 * prospective assignment. Append chronology is not owner acceptance scope.
 */
export function ownerReportSourcesDigest(items,ids,binding,assignment) {
 if(binding?.version!==1 || JSON.stringify(Object.keys(binding.statuses||{}))!==JSON.stringify(ids))throw Error('Prospective request binding is unavailable.');
 return assignmentDigest(ids.map(id=>{
  const item=structuredClone(items.get(id));
  if(!item || typeof binding.statuses[id]!=='string')throw Error('Exact request source is unavailable.');
  const own=item.assigned.filter(row=>row.by===ownerReportAssignmentBy(assignment));
  if(own.length){
   if(own.length!==1 || item.assigned.at(-1)!==own[0] || own[0].pane!==assignment.paneId || own[0].delivery!==assignment.deliveryId)throw Error('Prospective assignment history changed.');
   item.assigned=item.assigned.slice(0,-1);
   if(item.status==='assigned'&&binding.statuses[id]==='new')item.status='new';
  }
  delete item.updatedAt;
  return item;
 }));
}
