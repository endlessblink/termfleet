import path from 'node:path';
import {Bots} from './bots.mjs';
import {botCallerReceiptDirectory} from '../../scripts/lib/bot-caller.mjs';
import {newAgentTask} from '../../scripts/lib/new-agent-task.mjs';

const selectedPath=value=>{
 if(typeof value!=='string'||!path.isAbsolute(value)||value!==path.resolve(value)||value.length>4096||/[\u0000-\u001f\u007f]/.test(value))throw Error('An exact selected host source path is required.');
 return value;
};

/** A proposed trusted artifact only. Never writes or activates native config. */
export function buildOwnerLaunchSourceProfile({bots,callerOptions={},workspacePath}){
 if(!(bots instanceof Bots))throw Error('The actual loaded Bots instance is required.');
 return {version:1,kind:'termcontrol',callerReceiptsDir:selectedPath(botCallerReceiptDirectory(callerOptions)),botRecordsDir:selectedPath(bots.dir),
  ownerReportLaunch:{version:1,kind:'owner-report-exclusive-launch-v1',requirementsLedgerPath:selectedPath(path.join(bots.reqDir(),'ledger.jsonl')),
   workspacePath:selectedPath(workspacePath),providerStatePath:selectedPath(bots.providerState?.file)}};
}

/** The bounded first-worker task comes from canonical selected words only. */
export function ownerLaunchTask({brief,delivery}){
 if(brief?.error||!Array.isArray(brief?.named)||!brief.named.length||brief.named.length>100
  ||!Array.isArray(brief.open)||!Array.isArray(brief.locked)
  ||brief.named.some(row=>!/^R-\d+$/.test(row?.id||'')||typeof row.words!=='string'||!row.words.trim())
  ||new Set(brief.named.map(row=>row.id)).size!==brief.named.length)throw Error('Exact canonical request words are unavailable.');
 return newAgentTask(brief.named.map(row=>row.words).join('\n\n'),brief,delivery);
}
