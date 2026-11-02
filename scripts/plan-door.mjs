#!/usr/bin/env node
// The one door for plan tasks (S2.32). The database is the source; the plan file is regenerated from it after every change.
//   plan-door import [--force]            load the plan file into the database (refuses if the database already differs from the file, unless --force)
//   plan-door status <id> done|open       change one task
//   plan-door add --section "<name>" --prefix S2 "<text>"   add a task with the next free number
//   plan-door edit <id> "<text after the id>"                change a task's wording or notes
//   plan-door render                      rewrite the plan file from the database
//   plan-door check                       exit 1 and name the line if the file was edited by hand
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../termcontrol/bridge/task-store.mjs';
import { importTasksMd, renderTasksMd, setTaskStatus, addTask, editTask, viewDrift } from '../termcontrol/bridge/task-door.mjs';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = process.env.PLAN_DOOR_FILE || path.join(repo, 'openspec/changes/rebuild-termcontrol-message-core/tasks.md');
const DB = process.env.PLAN_DOOR_DB || path.join(os.homedir(), '.local/share/termfleet/plan-tasks.db');
const [command, ...rest] = process.argv.slice(2);
const fail = (m, code = 1) => { process.stderr.write(`${m}\n`); process.exit(code); };
const db = openStore(DB);
const flag = (n) => { const i = rest.indexOf(`--${n}`); return i >= 0 ? rest[i + 1] : undefined; };
const positional = rest.filter((a, i) => !a.startsWith('--') && !(i > 0 && rest[i - 1].startsWith('--') && ['section', 'prefix'].includes(rest[i - 1].slice(2))));
const onDisk = () => (fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf8') : '');
const guard = () => { const d = viewDrift(db, onDisk()); if (d.drift) fail(`The plan file was edited by hand (${d.firstDifference}). Nothing was changed. Run "plan-door import --force" to adopt that edit, or "plan-door render" to discard it.`); };
const write = () => fs.writeFileSync(FILE, renderTasksMd(db));
try {
  if (command === 'import') {
    const has = db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'plan_lines'").get().n && db.prepare('SELECT COUNT(*) AS n FROM plan_lines').get().n;
    if (has && !rest.includes('--force') && viewDrift(db, onDisk()).drift) fail('The database already holds a plan that differs from the file. Use --force to replace it with the file.');
    importTasksMd(db, onDisk()); console.log('imported');
  } else if (command === 'status') { guard(); setTaskStatus(db, positional[0], positional[1] === 'done' ? 'done' : 'open'); write(); console.log(`${positional[0]} ${positional[1]}`); }
  else if (command === 'add') { guard(); const id = addTask(db, { section: flag('section'), prefix: flag('prefix'), text: positional.join(' ') }); write(); console.log(id); }
  else if (command === 'edit') { guard(); editTask(db, positional[0], positional.slice(1).join(' ')); write(); console.log(`edited ${positional[0]}`); }
  else if (command === 'render') { write(); console.log('rendered'); }
  else if (command === 'check') { const d = viewDrift(db, onDisk()); if (d.drift) fail(`DRIFT: ${d.firstDifference}`); console.log('plan file matches the database'); }
  else fail('Use: import | status | add | edit | render | check');
} catch (error) { fail(String(error.message || error)); }
