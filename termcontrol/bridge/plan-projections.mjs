import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { planMeta, planDigest, viewDrift } from './task-door.mjs';

function atomicWrite(file, bytes) {
  const temporary = `${file}.plan-${process.pid}-${randomUUID()}`;
  let fd;
  try {
    fd = fs.openSync(temporary, 'wx', 0o600); fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
    fs.renameSync(temporary, file);
    const directory = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
  } finally { if (fd !== undefined) fs.closeSync(fd); try { fs.unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
}
export function checkPlanExports(db, { detailedFile, masterFile, carriedSha256 }) {
  const meta = planMeta(db); if (!meta) throw Error('Plan authority migration required; no current verified projection exists.');
  const output = db.prepare('SELECT * FROM plan_generations WHERE generation=?').get(meta.generation);
  if (output.state !== 'exported' || meta.exported_generation !== meta.generation) throw Error('Plan export pending; use plan-door repair, never import a stale view.');
  if (output.carried_sha256 !== carriedSha256) throw Error('DRIFT: carried source changed; explicitly render a new generation.');
  for (const [file, key] of [[detailedFile, 'detailed'], [masterFile, 'master']]) {
    const bytes = fs.readFileSync(file, 'utf8');
    if (planDigest(bytes) !== output[`${key}_sha256`]) throw Error(`DRIFT: ${key} view differs from committed generation ${meta.generation}${key === 'detailed' ? `; ${viewDrift(db, bytes).firstDifference || 'generation marker differs'}` : ''}`);
    if (key === 'detailed') {
      const current = viewDrift(db, bytes);
      if (current.drift) throw Error(`DRIFT: current completion applicability changed; explicitly render a new generation; ${current.firstDifference}`);
    }
  }
  return output;
}
/** No task transition is repeated. Re-export only the committed generation. */
export function repairPlanExports(db, { detailedFile, masterFile }) {
  db.exec('PRAGMA busy_timeout=3000; BEGIN IMMEDIATE');
  try {
    const meta = planMeta(db); if (!meta) throw Error('Plan authority migration required.');
    const output = db.prepare('SELECT * FROM plan_generations WHERE generation=?').get(meta.generation);
    if (typeof output.detailed_bytes !== 'string' || typeof output.master_bytes !== 'string') throw Error('Projection generation has not been prepared; explicitly render with canonical carried source.');
    for (const [file, key] of [[detailedFile, 'detailed'], [masterFile, 'master']]) {
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        const bytes = fs.readFileSync(file, 'utf8');
        const known = db.prepare(`SELECT 1 FROM plan_generations WHERE ${key}_sha256=? LIMIT 1`).get(planDigest(bytes));
        // An import is permitted to adopt its exact source; an unrelated hand edit is never overwritten during repair.
        const imported = key === 'detailed' && db.prepare('SELECT 1 FROM plan_generations WHERE imported_source=? LIMIT 1').get(bytes);
        if (!known && !imported) throw Error(`DRIFT: preserve hand-edited ${key} view before repair`);
      }
      atomicWrite(file, output[`${key}_bytes`]);
      if (planDigest(fs.readFileSync(file, 'utf8')) !== output[`${key}_sha256`]) throw Error('Projection read-back mismatch');
    }
    db.prepare("UPDATE plan_generations SET state='exported',error=NULL WHERE generation=?").run(meta.generation);
    db.prepare('UPDATE plan_meta SET exported_generation=?').run(meta.generation); db.exec('COMMIT'); return meta.generation;
  } catch (error) {
    db.exec('ROLLBACK');
    const meta = planMeta(db);
    if (meta) db.prepare("UPDATE plan_generations SET state='pending',error=? WHERE generation=?").run(String(error.message), meta.generation);
    throw Error(`State committed; export pending: ${error.message}`);
  }
}
