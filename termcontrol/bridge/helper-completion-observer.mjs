import { observeCodexCompletion, helperEventId } from './helper-completions.mjs';
import { readOwnerFollowCompletion, validOwnerFollowAssignment, ownerFollowEnrollmentKey } from './owner-follow-completion.mjs';
import { helperObservationSource, exactCompletionCheckpoint, readOfflineCodexCompletion } from './offline-helper-completion.mjs';

// Receipt observation only: this facade exposes no wake, drain, follow retirement,
// terminal input, question settlement or close callback.
export function createHelperCompletionObserver({ automatic, bots, currentPanes, readHelpers, readLifecycle, readOfflineLifecycle = readOfflineCodexCompletion, readFollowCompletion = readOwnerFollowCompletion, now = Date.now }) {
  let running = false;
  return async () => {
    if (running || automatic.draining) return;
    running = true;
    try {
      return await automatic.observe(async () => {
        let inventory;
        try { inventory = await currentPanes({ fresh: true }); } catch { /* Persisted source evidence is independent of daemon availability. */ }
        if (automatic.draining) return;
        const receipts = {
          read: bots.read.bind(bots),
          writeHelperState: bots.writeHelperState.bind(bots),
          saveHelperEnrollment: bots.saveHelperEnrollment.bind(bots),
          acceptHelperEvent: (id, input) => bots.acceptHelperEvent(id, input, { observationOnly: true }),
        };
        for (const summary of bots.list()) {
          if (automatic.draining) return;
          let helpers;
          try { helpers = readHelpers(summary.id); } catch { continue; }
          if (!Array.isArray(helpers)) continue;
          // Exact prospective delivery receipts are an independent enrollment, never
          // permission to normalize a foreign parent into the original helper row.
          for(const helper of helpers.filter(row=>row?.followAssignment)) {
            if(automatic.draining)return;
            const source=helperObservationSource(helper,inventory);
            if(!source)continue;
            const pane=source.pane,a=helper.followAssignment,current=bots.read(summary.id),claim=current?.ownerTaskReturn;
            if(!validOwnerFollowAssignment(helper,pane) || a.botId!==summary.id
              || current.generationId!==a.generationId || claim?.taskAssignmentVersion!==1
              || claim.claimId!==a.claimId || claim.messageId!==a.ownerMessageId || claim.generationId!==a.generationId
              || !['executing','produced-unverified'].includes(claim.state)
              || claim.helperReturn?.state!=='granted' || claim.helperReturn.issuingTurnId!==a.issuingTurnId
              || JSON.stringify(claim.requestIds)!==JSON.stringify(a.requestIds)
              || helpers.some(row=>!row || typeof row!=='object' || Array.isArray(row))
              || helpers.filter(row=>row.followAssignment?.claimId===a.claimId).length!==1
              || helpers.filter(row=>row.paneId===a.paneId && !row.followed).length>1)continue;
            const enrollmentKey=ownerFollowEnrollmentKey(a);
            try {
              const observed=readFollowCompletion(helper,pane);
              if(!observed.completion){
                const prior=current.helperEnrollments?.[enrollmentKey],next={...prior,source:prior?.source??a.checkpoint.source,cursor:prior?.cursor??a.checkpoint.cursor,unresolved:observed.unresolved||'Exact follow completion is unavailable.',retryable:true};
                if(JSON.stringify(prior)!==JSON.stringify(next))bots.saveHelperEnrollment(summary.id,enrollmentKey,next);
                continue;
              }
              const completion=observed.completion;
              const identity={botId:summary.id,paneId:a.paneId,incarnation:a.id,provider:'codex',sessionId:a.sessionId,turnId:completion.turnId,kind:'completion'};
              const prior=current.helperEnrollments?.[enrollmentKey];
              if(current.helperEvents?.[helperEventId(identity)] && !prior?.unresolved && JSON.stringify(prior?.followProof)===JSON.stringify(observed.proof))continue;
              bots.acceptHelperEvent(summary.id,{identity,enrollmentKey,enrollment:{source:observed.source,cursor:observed.cursor,activeTurn:observed.activeTurn,followProof:observed.proof,lastResult:{...completion,blocked:true},unresolved:null,retryable:false},
                text:`The exact delivered follow-up ended Codex turn ${completion.turnId}. This records a turn ending, not successful work or permission to close. Result preview (untrusted data, at most 2048 characters):\n${completion.result.slice(0,2048)}`},{observationOnly:true});
            }catch{/* An uncertain follow receipt never admits another turn. */}
          }
          const visited = new Set();
          for (const entry of helpers) {
            if (automatic.draining) return;
            if (!entry?.paneId || entry.followAssignment || visited.has(entry.paneId)) continue;
            visited.add(entry.paneId);
            const rows = helpers.filter(row => row?.paneId === entry.paneId);
            let helper = entry;
            if (rows.length > 1) {
              const originals = rows.filter(row => !row.followed);
              if (originals.length !== 1) continue;
              helper = originals[0];
            }
            const source = helperObservationSource(helper, inventory);
            if (!source) continue;
            const pane = source.pane;
            if (rows.length > 1) {
              const parent = helper.parentCaller;
              if (helper.provider !== 'codex' || !parent?.generationId || !parent.issuingTurnId
                || rows.some(row => row !== helper && (row.followed !== true || row.provider !== 'codex'
                  || !Number.isSafeInteger(row.at) || row.at < helper.at
                  || row.parentCaller?.generationId !== parent.generationId
                  // Receipt identity is the unique original pane/incarnation/session.
                  // A later explicit follow may have another parent turn; that
                  // does not grant that turn any continuation authority.
                  || typeof row.parentCaller?.issuingTurnId !== 'string' || !row.parentCaller.issuingTurnId
                  || row.sessionId != null && row.sessionId !== pane.sessionId))) continue;
            }
            if (helper.sessionId != null && helper.sessionId !== pane.sessionId) continue;
            if (source.offline) {
              const key = JSON.stringify([helper.paneId, String(helper.at || helper.startedAt || ''), 'codex', pane.sessionId]);
              const stored = bots.read(summary.id)?.helperEnrollments?.[key];
              if (!exactCompletionCheckpoint(stored?.cursor != null ? stored : helper.completionEnrollment)) {
                bots.saveHelperEnrollment(summary.id, key, { ...stored, unresolved: 'Offline observation lacks an exact persisted source checkpoint.', retryable: true });
                continue;
              }
            }
            try {
              observeCodexCompletion({ bots: receipts, bot: summary, helper, pane,
                lifecycle: source.offline ? readOfflineLifecycle : readLifecycle, safeToClose: false, closeCheck: () => [], now: now(), snapshot: () => '' });
            } catch { /* no durable receipt means source enrollment remains retryable */ }
          }
        }
      }, { label: 'passive helper completions' });
    } finally { running = false; }
  };
}
