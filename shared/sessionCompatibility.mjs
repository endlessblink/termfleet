/** Broad lifecycle projection stays opt-in. An exact-bound journal question is
 * already an explicit human wait and cannot be overwritten by legacy activity. */
export function sessionCompatibilitySidecar(sidecar,head,authority=false) {
 const next={...sidecar,...(head ? {sessionEventBinding:head.identity,sessionEventSeq:head.seq}:{})};
 const pending=head?.state?.question && !head.state.ended && !head.state.completion &&
  (head.state.authorityProducer || head.state.question.publisher) && sidecar.sessionId===head.identity.sessionId &&
  (!sidecar.paneId || sidecar.paneId===head.identity.paneId);
 if(pending) return {...next,turn:'waiting',turnReason:head.state.question.reason==='approval' ? 'permission_request':'operator_question',now:'Waiting for your input'};
 if(!authority) return next;
 if(!head) {next.turn='unknown';delete next.turnReason;delete next.now;return next;}
 next.turn=head.state.lifecycle==='waiting' ? 'waiting' : ['finished','idle','ended'].includes(head.state.lifecycle) ? 'idle' : head.state.lifecycle==='working' ? 'working':'unknown';
 if(head.state.now && ['working','waiting'].includes(head.state.lifecycle)) next.now=head.state.now.text;
 else delete next.now;
 if(head.state.question) next.turnReason=head.state.question.reason==='approval' ? 'permission_request':'operator_question';
 else delete next.turnReason;
 return next;
}
