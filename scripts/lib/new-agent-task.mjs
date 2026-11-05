import {briefBlock} from '../../termcontrol/bridge/requirements.mjs';

const earlierSessions='Earlier agent sessions in this folder (what was said and decided before): run `termfleet-session-digest recent`, or `termfleet-session-digest search <words>`, before asking Noam to repeat anything. Never run a headed (visible) browser or test, or open a window on Noam\'s screen, unless he approves it with a button question in the app: use headless runs or xvfb-run.';

/** Existing ordinary startup instructions, shared by the CLI and host producer. */
export function newAgentTask(task,brief,delivery){
 if(typeof task!=='string'||!task.trim())throw Error('A nonempty initial task is required.');
 if(!/^D-[a-f0-9]{8}$/.test(delivery||''))throw Error('Exact delivery identity is required.');
 if(brief?.error)throw Error('Exact canonical request words are unavailable.');
 const context=`${task.trim()}\n\n${earlierSessions}`;
 return brief?.named?.length?`${context}\n\n${briefBlock(brief,{delivery})}`:`${context}\n\n[delivery ${delivery}]`;
}
