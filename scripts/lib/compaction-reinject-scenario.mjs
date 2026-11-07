// Runs INSIDE the private sandbox from the installed release (see compaction-reinject-recipe.mjs). Prints one JSON observation.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {privateHomeMounted} from './private-process-boundary.mjs';
import {captureMessage,record} from '../../termcontrol/bridge/requirements.mjs';
import {hook} from '../termfleet-asks.mjs';

const [root,taskId]=process.argv.slice(2);
assert.ok(privateHomeMounted(path.join(root,'home')),'Compaction observation needs the physical private boundary');
assert.match(taskId,/^S2\.\d+$/);
const dir=path.join(root,'requirements');fs.mkdirSync(dir);
const [open,finished,other]=captureMessage({text:'Fix the header jump on Running\n\nAdd the phone view\n\nRename the tab',project:'termfleet',source:'scenario',askN:1},{dir});
record([{e:'assign',id:open.id,pane:'terminal-mine',delivery:'D-00000001'},{e:'assign',id:finished.id,pane:'terminal-mine',delivery:'D-00000002'},
  {e:'status',id:finished.id,status:'done',evidence:'x'},{e:'assign',id:other.id,pane:'terminal-other',delivery:'D-00000003'}],{dir});
const env={TERMFLEET_REQ_DIR:dir,TERMFLEET_PANE_ID:'terminal-mine'};
const user=(text)=>JSON.stringify({type:'user',message:{role:'user',content:text}});
const run=(source)=>hook({transcript_path:'/t.jsonl',hook_event_name:'SessionStart',source},{readLines:()=>[user('hello there friend')],env});
const compact=run('compact')?.hookSpecificOutput?.additionalContext||'';
assert.match(compact,/Assigned to this terminal and still open \(from the record, not from your summary\)/); // 1: labelled as coming from the record
assert.ok(compact.includes(`${open.id} (`)&&compact.includes('"Fix the header jump on Running"')); // 2: the open item returns verbatim
assert.ok(!compact.includes(`${finished.id} (`)); // 3: a finished item is not re-injected
assert.ok(!compact.includes('Rename the tab')); // 4: another terminal's item is not re-injected
assert.ok(!(run('startup')?.hookSpecificOutput?.additionalContext||'').includes('Assigned to this terminal')); // 5: only a compaction re-injects the assigned items
process.stdout.write(JSON.stringify({recipe:'termfleet-compaction-reinject-v1',taskId,checks:5,projectionSha256:createHash('sha256').update(compact).digest('hex')}));
