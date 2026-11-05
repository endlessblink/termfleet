import { assignmentClaim } from '../../scripts/lib/owner-assignment.mjs';
import {validAnyOwnerReportIntent} from './owner-report-intent.mjs';
import {validReportOnlyGrant} from './owner-report-recovery.mjs';
// An explicit intake-time workflow capability is separate from global automatic
// admission. This observer supplies current facts, never an all-clear verdict.
export function createManualHelperReturnObserver({ automatic, bots, currentPanes, readLifecycle, readQuestion, now = Date.now }) {
  let running = false;
  return async () => {
    if (running || automatic.draining) return;
    running = true;
    try {
      for (const { id } of bots.list()) {
        if (automatic.draining) return;
        const initial = bots.read(id), ownerWorkflow = initial?.ownerTaskReturn?.helperReturn?.state === 'granted';
        const policies=[{ownerWorkflow,claim:ownerWorkflow ? initial.ownerTaskReturn : initial?.agentTask},
          ...Object.entries(initial?.ownerAssignments || {}).filter(([key,record])=>key!==initial?.ownerTaskReturn?.claimId && record.ack?.state==='armed')
            .map(([ownerAssignmentId])=>({ownerWorkflow:true,ownerAssignmentId,claim:assignmentClaim(initial,ownerAssignmentId)}))];
        for(const policy of policies) {
        const {claim,ownerWorkflow,ownerAssignmentId}=policy,grant=claim?.helperReturn;
        const intent=initial?.ownerAssignments?.[ownerAssignmentId||claim?.claimId]?.reportIntent;
    if(validAnyOwnerReportIntent(intent)&&validReportOnlyGrant(intent))continue;
        if (grant?.state !== 'granted' || claim.state !== 'produced-unverified') continue;
        const inventory = await currentPanes({ fresh: true });
        if (!inventory?.daemon || automatic.draining) continue;
        const events = Object.entries(initial.helperEvents || {}).filter(([,event]) => event.state === 'observed' && event.identity?.kind === 'completion');
        for (const [eventId,event] of events) {
          try {
            const matches = inventory.panes.filter(pane => pane.id === event.identity.paneId);
            if (matches.length !== 1) continue;
            const pane = matches[0];
            if (pane.provider !== 'codex' || !pane.alive || pane.sleeping || pane.turn !== 'idle' || pane.producing
              || pane.pendingTools !== false || pane.sessionId !== event.identity.sessionId) continue;
            const before = readLifecycle(pane);
            if (before.unresolved || before.more || before.activeTurn !== null || before.completions?.at(-1)?.turnId !== event.identity.turnId) continue;
            const question = await readQuestion(pane);
            if (question !== null || automatic.draining) continue;
            const fresh = await currentPanes({ fresh: true });
            const current = fresh?.daemon && fresh.panes.filter(row => row.id === pane.id);
            if (!current || current.length !== 1 || current[0].provider !== pane.provider || current[0].sessionId !== pane.sessionId || !current[0].alive
              || current[0].sleeping || current[0].turn !== 'idle' || current[0].producing || current[0].pendingTools !== false) continue;
            // Re-read after asynchronous prompt/inventory reads: a new turn,
            // truncation or appended result invalidates the old observation.
            const after = readLifecycle(current[0]);
            if (JSON.stringify(before) !== JSON.stringify(after)) continue;
            bots.reconcileAgentTaskReturn(id,{ ownerWorkflow, ...(ownerAssignmentId ? {ownerAssignmentId} : {}), eventId, identity:event.identity, generationId:grant.generationId,
              issuingTurnId:grant.issuingTurnId, activeTurn:null, question:null, draining:false, at:now() });
          } catch { /* missing/malformed coverage never admits a return */ }
        }
        }
      }
    } finally { running = false; }
  };
}
