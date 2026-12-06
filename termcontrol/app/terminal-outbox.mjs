// A terminal outbox is a local presentation of one unchanged server send ID.
// It neither writes to the terminal nor treats an acknowledgement as a transcript.
export function updateTerminalOutbox(memory,event) {
 if(event.phase==='sending'||(memory.terminalOutbox?.id===event.id&&['uncertain','accepted'].includes(event.phase))){
   memory.terminalOutbox={id:event.id,text:event.text,at:event.at,phase:event.phase};
 }else if(memory.terminalOutbox?.id===event.id){
   delete memory.terminalOutbox;
 }
 return memory.terminalOutbox??null;
}
export function paintTerminalOutbox(main,pending,label,markup) {
 const old=main.querySelector('.terminal-outbox');
 if(!pending){old?.remove();return}
 const host=main.querySelector('.bot-feed')||main;
 const node=old||main.ownerDocument.createElement('section');
 node.className='terminal-outbox';
 node.setAttribute('aria-live','polite');
 if(node.dataset.attempt===pending.id&&node.dataset.phase===pending.phase)return;
 node.dataset.attempt=pending.id;node.dataset.phase=pending.phase;
 node.innerHTML=markup(pending.text,label);
 if(!old)host.append(node);
}

// A feed row has no send ID. This is presentation deduplication, not a
// delivery receipt. Never match old, partial, undated, or ambiguous rows.
export function unconfirmedSent(queue, events) {
 const pending = [].concat(queue || []).filter(entry => entry && entry.text);
 if (!pending.length) return pending;
 const groups = new Map();
 for (const entry of pending) {
   const group = groups.get(entry.text) ?? [];
   group.push(entry);
   groups.set(entry.text, group);
 }
 const candidates = new Map();
 for (const row of events || []) {
   if (row.kind !== 'user' || !groups.has(row.text) || !row.at) continue;
   const at = typeof row.at === 'number' ? row.at : Date.parse(row.at);
   if (!Number.isFinite(at)) continue;
   const stamps = candidates.get(row.text) ?? new Map();
   stamps.set(at, (stamps.get(at) ?? 0) + 1);
   candidates.set(row.text, stamps);
 }
 const matched = new Set();
 for (const [words, group] of groups) {
   if (group.some(entry => !Number.isFinite(entry.submissionStartedAt))) continue;
   const ordered = [...group].sort((a, b) => a.submissionStartedAt - b.submissionStartedAt);
   const rows = [...(candidates.get(words) ?? [])];
   // A row that cannot belong to a later send can be used on its own.
   while (ordered.length > 1) {
     const start = ordered[0].submissionStartedAt, next = ordered[1].submissionStartedAt;
     const window = rows.filter(([at]) => at >= start && at < next);
     if (window.length !== 1 || window[0][1] !== 1) break;
     matched.add(ordered.shift());
   }
   const eligible = rows.filter(([at]) => at >= ordered[0].submissionStartedAt);
   // If the records could map to multiple sends, remove none until all can
   // be observed injectively. It must also be safe to rerender the same feed.
   if (eligible.length !== ordered.length || eligible.some(([,count]) => count !== 1)) continue;
   const times = eligible.map(([at]) => at).sort((a,b) => a-b);
   if (times.every((at,i) => at >= ordered[i].submissionStartedAt)) for (const entry of ordered) matched.add(entry);
 }
 return pending.filter(entry => !matched.has(entry));
}
