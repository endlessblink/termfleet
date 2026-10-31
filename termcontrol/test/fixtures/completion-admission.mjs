// Explicit complete authority for isolated synthetic fixtures only. Production
// has no adapter for complete denial/pending-tool coverage and defaults unknown.
export const fixtureCompletionObservation = (_id,event) => ({
 paused:false,draining:false,cancelled:false,activeTurn:null,
 botGeneration:event.parentIdentity?.generationId,ownerMessageId:event.parentIdentity?.ownerMessageId,
 identity:event.identity,sourceRevision:'isolated-complete-fixture',observedAt:Date.now(),
 executionBlockers:Object.fromEntries(['questions','denials','deliveries'].map(kind=>[kind,{state:'clear',refs:[]}]))
});
