import { observeCodexCompletion, helperEventId } from './helper-completions.mjs';
import { readOwnerFollowCompletion, readOwnerInitialInput, validOwnerFollowAssignment, ownerFollowEnrollmentKey } from './owner-follow-completion.mjs';
import { helperObservationSource, exactCompletionCheckpoint, readOfflineCodexCompletion } from './offline-helper-completion.mjs';
import { validOwnerReportIntent, ownerReportHelper, ownerReportProjection, reportIntentObservation } from './owner-report-intent.mjs';
import {validExclusiveLaunchIntent,observeExclusiveLaunch} from './owner-exclusive-launch.mjs';
import { isDeepStrictEqual } from 'node:util';

// Receipt observation only: this facade exposes no wake, drain, follow retirement,
// terminal input, question settlement or close callback.
export function createHelperCompletionObserver({ automatic, bots, currentPanes, readHelpers, readLifecycle, readOfflineLifecycle = readOfflineCodexCompletion, readFollowCompletion = readOwnerFollowCompletion, workspacePath, observeLaunch=observeExclusiveLaunch, now = Date.now }) {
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
           // Historical report debt is independent of current execution eligibility.
           // This sink intentionally bypasses helper events: those capture current
           // parent authority, can pin grants and can project rows into the chat.
           for(const [assignmentId,record] of Object.entries(bots.read(summary.id)?.ownerAssignments||{})) {
             if(automatic.draining)return;
             const intent=record?.reportIntent;
             if(!intent)continue;
             let observation={version:1,state:'unresolved',reason:'Reserved report identity is invalid.'};
              if(validExclusiveLaunchIntent(intent)&&intent.core.assignment.botId===summary.id&&intent.core.assignment.claimId===assignmentId){
                try{
                  const launch=observeLaunch(record,inventory?.panes?.find(pane=>pane.id===intent.core.assignment.paneId),{workspacePath,now:now()});
                  let savedRecord=record;
                  if(launch.launchObservation&&!isDeepStrictEqual(record.launchObservation,launch.launchObservation)){
                    const fresh=bots.read(summary.id),saved=fresh?.ownerAssignments?.[assignmentId];
                    if(!saved||!isDeepStrictEqual(saved.reportIntent,intent)||!isDeepStrictEqual(saved.launchObservation,record.launchObservation))throw Error('Launch observation changed.');
                    saved.launchObservation=launch.launchObservation;
                    if(bots.writeHelperState(fresh)!==true)throw Error('Launch observation save is unverified.');
                    savedRecord=bots.read(summary.id)?.ownerAssignments?.[assignmentId];
                    if(!isDeepStrictEqual(savedRecord?.launchObservation,launch.launchObservation))throw Error('Launch observation readback is unverified.');
                  }
                  const projection=ownerReportProjection(savedRecord);
                  if(projection){
                    const {assignment:a,helper,firstInput,sourcePath}=projection;
                    const pane={id:a.paneId,provider:a.provider,sessionId:a.sessionId,runtimeRunId:projection.runtimeRunId};
                    observation=reportIntentObservation(savedRecord,readOwnerInitialInput(helper,pane,{file:sourcePath,headerBinding:{source:a.checkpoint.source,cursor:a.checkpoint.cursor,headerSha256:firstInput.headerSha256,cliVersion:firstInput.cliVersion,historyMode:firstInput.historyMode}}));
                  }else observation={version:1,state:'unresolved',reason:launch.unresolved||'The exact first input is unverified.'};
                }catch{observation={version:1,state:'unresolved',reason:'The saved exclusive launch or exact result source is unverified.'};}
              }else if(validOwnerReportIntent(intent) && intent.core.assignment.botId===summary.id && intent.core.assignment.claimId===assignmentId) {
               const helper=ownerReportHelper(intent),a=intent.core.assignment;
               const pane={id:a.paneId,provider:a.provider,sessionId:a.sessionId,runtimeRunId:intent.core.runtimeRunId};
               try{observation=reportIntentObservation(intent,readFollowCompletion(helper,pane));}
               catch{observation={version:1,state:'unresolved',reason:'Reserved report lifecycle is unreadable.'};}
             }
             // Only passive receipt persistence may retry a fresh authority read.
             // Terminal effects and event acceptance never pass through this loop.
             for(let attempt=0;attempt<2;attempt++){
             const fresh=bots.read(summary.id),saved=fresh?.ownerAssignments?.[assignmentId];
             if(!saved || !isDeepStrictEqual(saved.reportIntent,intent) || isDeepStrictEqual(saved.reportObservation,observation))break;
             // Preserve the first exact receipt if a later read becomes uncertain.
              if(saved.reportObservation?.state==='observed'){
                const prior=saved.reportObservation;
                // An old preview may gain full bytes for exactly the same receipt;
                // uncertainty or a different receipt cannot replace saved evidence.
                const comparableProof={...observation.proof};
                if(!Object.hasOwn(prior.proof,'completionOffset'))delete comparableProof.completionOffset;
                if(prior.resultCompleteness==='complete' || observation.state!=='observed' || observation.resultCompleteness!=='complete'
                  || !isDeepStrictEqual(prior.identity,observation.identity) || !isDeepStrictEqual(prior.proof,comparableProof))break;
              }
             saved.reportObservation=observation;
             if(bots.writeHelperState(fresh)===true)break;
             }
           }
          // Only the current intake-time grant can enroll an ordinary initial
          // result. Historical debt and fixed receivers remain passive above.
          bots.observeExclusiveOwnerReturn?.(summary.id);
          bots.settleVerifiedStarts?.(summary.id);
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
             if(validExclusiveLaunchIntent(current?.ownerAssignments?.[a.claimId]?.reportIntent))continue;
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
