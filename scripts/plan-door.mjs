#!/usr/bin/env node
// One project-plan boundary. Unsupported evidence never grants Done.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../termcontrol/bridge/task-store.mjs';
import { importTasksMd, setTaskStatus, addTask, editTask, appendTaskNote, initializePlanAuthority, authorityInitialized, planMeta, planDigest, recordPlanProjection, registerPlanPolicy, completePlanTask } from '../termcontrol/bridge/task-door.mjs';
import { repairPlanExports, checkPlanExports } from '../termcontrol/bridge/plan-projections.mjs';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const detailedFile = process.env.PLAN_DOOR_FILE || path.join(repo, 'openspec/changes/rebuild-termcontrol-message-core/tasks.md');
const masterFile = process.env.PLAN_DOOR_MASTER || path.join(repo, 'MASTER_PLAN.md');
const carriedFile = process.env.PLAN_DOOR_CARRIED || path.join(repo, 'docs/plan-review/carried.json');
const database = process.env.PLAN_DOOR_DB || path.join(os.homedir(), '.local/share/termfleet/plan-tasks.db');
const [command, ...args] = process.argv.slice(2);
const positional = [], flags = new Map(), valued = new Set(['section', 'prefix', 'operation', 'revision', 'generation', 'verification', 'commit', 'reason']);
let db;
try {
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('--')) { positional.push(args[i]); continue; }
    const key = args[i].slice(2);
    if (flags.has(key) || (!valued.has(key) && key !== 'force')) throw Error(`Unknown or duplicate flag --${key}`);
    if (key === 'force') flags.set(key, true);
    else { const value = args[++i]; if (value === undefined || value.startsWith('--')) throw Error(`Missing --${key} value`); flags.set(key, value); }
  }
  if (!['import', 'migrate', 'status', 'add', 'edit', 'note', 'policy', 'complete', 'render', 'repair', 'check'].includes(command)) throw Error('Use: import | migrate | status | add | edit | note | policy | complete | render | repair | check');
  const carriedBytes = fs.readFileSync(carriedFile, 'utf8'), carried = JSON.parse(carriedBytes);
  if (!Array.isArray(carried)) throw Error('Canonical carried source must be an array');
  const carriedSha256 = planDigest(carriedBytes), files = { detailedFile, masterFile, carriedSha256 };
  // Do not create a store as a side effect of checking a nonexistent plan.
  if (['check', 'repair'].includes(command) && !fs.existsSync(database)) throw Error('Plan store is absent; explicit import required.');
  db = openStore(database);
  const onDisk = () => fs.existsSync(detailedFile) ? fs.readFileSync(detailedFile, 'utf8') : '';
  const numberFlag = key => { if (!flags.has(key)) return undefined; const n = Number(flags.get(key)); if (!Number.isSafeInteger(n) || n < 0) throw Error(`Invalid --${key}`); return n; };
  const options = { verification: flags.get('verification'), commit: flags.get('commit'), reason: flags.get('reason'), operationId: flags.get('operation'), expectedRevision: numberFlag('revision'), expectedGeneration: numberFlag('generation'), projection: { carried, carriedSha256 }, carriedSha256,
    ...(!authorityInitialized(db) ? { legacyViews: { detailed: onDisk(), master: fs.existsSync(masterFile) ? fs.readFileSync(masterFile, 'utf8') : null } } : {}) };
  const guard = () => {
    if (!authorityInitialized(db)) throw Error('Plan authority migration required; use explicit migrate on a verified copy first.');
    if (planMeta(db).generation !== planMeta(db).exported_generation) repairPlanExports(db, files);
    checkPlanExports(db, files);
  };
  if (command === 'check') { checkPlanExports(db, files); console.log('plan file and MASTER_PLAN.md match the current committed database generation'); }
  else if (command === 'repair') { repairPlanExports(db, files); console.log('repaired committed plan generation'); }
  else if (command === 'migrate') { initializePlanAuthority(db, options); recordPlanProjection(db, options); repairPlanExports(db, files); console.log('migrated historical claims; current completion remains unverified'); }
  else if (command === 'import') {
    if (authorityInitialized(db) && !flags.has('force')) guard();
    importTasksMd(db, onDisk(), options); repairPlanExports(db, files); console.log('imported historical claims; current completion remains unverified');
  } else if (command === 'render') {
    if (!authorityInitialized(db)) throw Error('Plan authority migration required; render never silently migrates legacy state.');
    if (planMeta(db).generation !== planMeta(db).exported_generation) repairPlanExports(db, files);
    recordPlanProjection(db, options); repairPlanExports(db, files); console.log('rendered current evidence view');
  } else {
    guard();
    let added;
    if (command === 'status') { if (positional.length !== 2) throw Error('Use status <id> done|open|working|verifying'); setTaskStatus(db, positional[0], positional[1], options); }
    else if (command === 'add') added = addTask(db, { section: flags.get('section'), prefix: flags.get('prefix'), text: positional.join(' ') }, options);
    else if (command === 'edit') editTask(db, positional[0], positional.slice(1).join(' '), options);
    else if (command === 'note') appendTaskNote(db, positional[0], positional.slice(1).join(' '), options);
    else if (command === 'policy') { if(positional.length!==2)throw Error('Use policy <id> <registered-recipe>'); registerPlanPolicy(db,positional[0],positional[1],options); }
    else if (command === 'complete') { if(positional.length!==1)throw Error('Use complete <id>'); completePlanTask(db,positional[0],options); }
    // S2.123 (R-36759): an add says which number it gave on its last line, so a shortened output cannot hide it (28 Nov: a claim landed
    // on another agent's row because only "add saved" was read).
    repairPlanExports(db, files); console.log(added !== undefined ? `add saved: ${typeof added === 'string' ? added : added?.id ?? JSON.stringify(added)}` : `${command} saved`);
  }
} catch (error) { console.error(error.message || error); process.exitCode = 1; }
finally { db?.close(); }
