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
