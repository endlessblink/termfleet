// TF-138/F17: observe the installed CLI, never infer another item's readiness.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { requestDaemon, defaultDaemonSocket } from '../termfleetctl.mjs';
import { paneSidecarPath } from './agent-status-paths.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const requireThat = (value, gap) => { if (!value) throw Error(gap); };
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const runIdentity = row => JSON.stringify([row.id,row.pid,row.runtimeRunId,row.initialCwd,row.command,row.lastExit]);
export const STATUS_RECIPE = 'termfleet-installed-pane-status-v1';
export function validateProductionStatusPaths(env=process.env,user=os.userInfo()) {
  const home=user.homedir;
  requireThat(!env.TC_CONFIG_DIR && !env.TERMFLEET_REQ_DIR && !env.TERMFLEET_DAEMON_SOCKET && !env.TERMFLEET_DATA_DIR
    && (!env.HOME || env.HOME===home)
    && (!env.XDG_DATA_HOME || env.XDG_DATA_HOME===path.join(home,'.local/share'))
    && (!env.XDG_CONFIG_HOME || env.XDG_CONFIG_HOME===path.join(home,'.config'))
    && (!env.XDG_RUNTIME_DIR || env.XDG_RUNTIME_DIR===`/run/user/${user.uid}`),
  'private or overridden runtime paths cannot establish production status evidence; this recipe supports the standard installed user paths');
  return {command:path.join(home,'.local/bin/termfleet-team')};
}

/** Read Linux parent/FD metadata only, never conversation contents or process env. */
export function processOwnsExactConversation(rootPid,sessionId,procRoot='/proc') {
  if(!Number.isSafeInteger(rootPid) || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(sessionId || ''))return false;
  try{
    const parents=new Map();
    for(const id of fs.readdirSync(procRoot).filter(id=>/^\d+$/.test(id))){
      try{const stat=fs.readFileSync(path.join(procRoot,id,'stat'),'utf8');const fields=stat.slice(stat.lastIndexOf(')')+2).split(' ');parents.set(Number(id),Number(fields[1]));}catch{}
    }
    const descendants=[...parents.keys()].filter(pid=>{
      const seen=new Set();let current=pid;
      while(current>0 && !seen.has(current)){if(current===rootPid)return true;seen.add(current);current=parents.get(current);}
      return false;
    });
    const sessions=new Set();
    for(const pid of descendants){
      try{for(const fd of fs.readdirSync(path.join(procRoot,String(pid),'fd'))){
        try{const name=path.basename(fs.readlinkSync(path.join(procRoot,String(pid),'fd',fd)));
          const match=/^rollout-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-([a-f0-9-]+)\.jsonl$/i.exec(name);
          if(match)sessions.add(match[1]);
        }catch{}
      }}catch{}
    }
    return sessions.size===1 && sessions.has(sessionId);
  }catch{return false;}
}

/** Pure observation validator. Inputs here are collected by the fixed producer below. */
export function validateInstalledPaneObservation({ paneIds, daemon, rows, sides, expectedItems, actualItems, now = Date.now() }) {
  requireThat(Array.isArray(paneIds) && paneIds.length === 2 && new Set(paneIds).size === 2 && paneIds.every(id => /^terminal-[\w-]+$/.test(id)), 'two exact existing terminal IDs are required');
  requireThat(Array.isArray(daemon) && Array.isArray(rows) && Array.isArray(sides) && sides.length === 2, 'fresh daemon and installed CLI observations are required');
  const receipts = paneIds.map((id, index) => {
    const lives = daemon.filter(row => row.id === id && row.lastExit == null), matches = rows.filter(row => row.id === id), side = sides[index];
    requireThat(lives.length === 1 && matches.length === 1 && Number.isSafeInteger(lives[0].pid) && lives[0].pid>0 && nonempty(lives[0].runtimeRunId), 'each selected terminal must have an exact live daemon process/run identity and installed CLI row');
    requireThat(side?.paneId === id && nonempty(side.sessionId) && nonempty(side.cwd) && Number.isFinite(side.updatedAt) && side.updatedAt <= now && now - side.updatedAt < 300000, 'exact fresh pane/session sidecar binding is missing');
    const goal = side.declaredGoal || side.statedGoal;
    requireThat(nonempty(goal) && nonempty(side.statedTask) && matches[0].goal === goal && matches[0].task === side.statedTask, 'natural populated Goal/Task fields do not match the exact pane');
    const expected = expectedItems[index], actual = actualItems[index];
    requireThat(Array.isArray(expected) && expected.length > 0 && expected.every(id=>/^R-\d+$/.test(id)) && new Set(expected).size===expected.length && Array.isArray(actual) && JSON.stringify([...expected].sort()) === JSON.stringify([...actual].sort()), 'natural exact-session unfinished items were not verified through the installed reader');
    return { paneId: id, runSha256:digest(runIdentity(lives[0])), sessionSha256: digest(side.sessionId), fieldsSha256: digest(JSON.stringify([goal,side.statedTask])), itemsSha256: digest(JSON.stringify([...actual].sort())) };
  });
  requireThat(sides[0].cwd === sides[1].cwd && sides[0].sessionId !== sides[1].sessionId && receipts[0].fieldsSha256 !== receipts[1].fieldsSha256, 'two independent same-folder conversations with distinct natural statuses are required');
  requireThat(!actualItems[0].some(id => actualItems[1].includes(id)), 'unfinished items leaked across terminal conversations');
  return receipts;
}

/** Verify the complete tracked source/test closure, not a user-supplied receipt. */
export function inspectInstalledStatusSource({ repo, revision, command }) {
  requireThat(path.isAbsolute(repo || '') && /^[a-f0-9]{40,64}$/.test(revision || ''), 'an exact committed source revision is required');
  const executable = fs.realpathSync(command);
  requireThat(executable.endsWith('/scripts/termfleet-team.mjs'), 'installed termfleet-team does not resolve to its supported source entry');
  const sourceRoot = path.dirname(path.dirname(executable));
  const git = args => execFileSync('git', ['-C',repo,...args], {maxBuffer:128*1024*1024});
  requireThat(git(['rev-parse',`${revision}^{commit}`]).toString().trim() === revision, 'source revision is not an exact commit');
  // Match tf-release's shipped parts. Root tests are verified in the exact source
  // checkout by the recipe and are deliberately absent from deployed archives.
  const files = git(['ls-tree','-r','--name-only','-z',revision,'--','scripts','shared','termcontrol','package.json','package-lock.json']).toString().split('\0').filter(Boolean);
  requireThat(files.includes('scripts/termfleet-team.mjs') && files.includes('termcontrol/test/pane-sidecar-readers.test.mjs'), 'status reader source and scenario are missing from the revision');
  const hashes = [],bytesByName=new Map();
  const sources=files.filter(name => /\.(?:mjs|cjs|js|ts|tsx|html|css|json|sh|py)$/.test(name));
  // Source files only: never read runtime chat data or evidence directories.
  for (const name of sources) {
    const original = git(['show',`${revision}:${name}`]), actual = fs.readFileSync(path.join(sourceRoot,name));
    requireThat(actual.equals(original), `installed source differs from the revision: ${name}`);
    bytesByName.set(name,actual);
    hashes.push([name,digest(actual)]);
  }
  const pending=['scripts/termfleet-team.mjs'],visited=new Set();
  while(pending.length){
    const name=pending.pop();if(visited.has(name))continue;visited.add(name);
    const bytes=bytesByName.get(name);requireThat(bytes,`installed dependency is not committed: ${name}`);
    if(!name.endsWith('.mjs'))continue;
    for(const match of bytes.toString().matchAll(/(?:from\s*|import\s*\(\s*|import\s*)['"](\.[^'"]+\.(?:mjs|json))['"]/g)){
      pending.push(path.posix.normalize(path.posix.join(path.posix.dirname(name),match[1])));
    }
  }
  return { command:executable,sourceRoot,sourceSha256:digest(JSON.stringify(hashes)) };
}

/** Read-only production producer. No private fixture or endpoint overrides count as production. */
export async function collectInstalledPaneStatus({ repo, revision, paneIds }) {
  requireThat(Array.isArray(paneIds) && paneIds.length===2 && new Set(paneIds).size===2 && paneIds.every(id=>/^terminal-[\w-]+$/.test(id)), 'two exact existing terminal IDs are required');
  const {command}=validateProductionStatusPaths();
  const source = inspectInstalledStatusSource({repo,revision,command});
  const before = paneIds.map(id => fs.readFileSync(paneSidecarPath(id)));
  const sides = before.map(bytes => JSON.parse(bytes));
  const life = await requestDaemon({type:'listSessions'},defaultDaemonSocket());
  requireThat(life.ok && Array.isArray(life.value?.sessions), 'live daemon session list is unavailable');
  const conversationBound=()=>paneIds.every((id,index)=>{
    const matches=life.value.sessions.filter(row=>row.id===id && row.lastExit==null);
    return matches.length===1 && processOwnsExactConversation(matches[0].pid,sides[index].sessionId);
  });
  requireThat(conversationBound(), 'exact conversation ownership is unverified: this recipe requires one unambiguous canonical Codex rollout FD in each live terminal process tree');
  const result = spawnSync(process.execPath,[source.command,'list','--json'],{encoding:'utf8',timeout:15000,maxBuffer:4*1024*1024});
  requireThat(result.status === 0 && !result.error && !result.signal, 'installed status command failed');
  const {untakenItems} = await import(pathToFileURL(source.command).href);
  const {loadLedger} = await import(pathToFileURL(path.join(source.sourceRoot,'termcontrol/bridge/requirements.mjs')).href);
  const items = [...loadLedger().items.values()];
  const expectedItems = sides.map(side => items.filter(item => item.status === 'new' && /^(?:codex|claude|opencode):/.test(item.source || '') && item.source.split(':').slice(1).join(':') === side.sessionId).map(item => item.id));
  const actualItems = paneIds.map(id => untakenItems({env:{},selfId:id}).map(item => item.id));
  const observations = validateInstalledPaneObservation({paneIds,daemon:life.value.sessions,rows:JSON.parse(result.stdout),sides,expectedItems,actualItems});
  const after = await requestDaemon({type:'listSessions'},defaultDaemonSocket());
  requireThat(after.ok && paneIds.every(id => {
    const a=life.value.sessions.filter(row=>row.id===id), b=(after.value?.sessions || []).filter(row=>row.id===id);
    return a.length===1 && b.length===1 && runIdentity(a[0])===runIdentity(b[0]);
  }), 'terminal identity changed during observation');
  requireThat(paneIds.every((id,index)=>before[index].equals(fs.readFileSync(paneSidecarPath(id)))), 'pane status changed during observation; retry read-only');
  requireThat(conversationBound(), 'conversation process ownership changed during observation');
  requireThat(inspectInstalledStatusSource({repo,revision,command}).sourceSha256===source.sourceSha256, 'installed code changed during observation');
  return {version:1,producer:STATUS_RECIPE,revision,observedAt:Date.now(),installedCommand:source.command,sourceSha256:source.sourceSha256,observations};
}
