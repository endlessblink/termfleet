/**
 * The one door for plan tasks (S2.32, Noam R-22995): the database is the source, the plan file is a generated view of it.
 * Every line of the file is kept in order (headings and prose too), so the view renders back byte for byte; a task line is also a row you can change by id.
 */
const TASK_LINE = /^- \[( |x)\] (\S+)(.*)$/s;

export function ensureSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS plan_lines (pos REAL PRIMARY KEY, kind TEXT NOT NULL, task_id TEXT, done INTEGER, section TEXT, raw TEXT NOT NULL);`);
}

/** Replaces the stored plan with the lines of `text` (an import is a full, repeatable snapshot). */
export function importTasksMd(db, text) {
  ensureSchema(db);
  const put = db.prepare('INSERT INTO plan_lines (pos, kind, task_id, done, section, raw) VALUES (?, ?, ?, ?, ?, ?)');
  db.exec('BEGIN; DELETE FROM plan_lines;');
  try {
    let section = null;
    text.split('\n').forEach((line, i) => {
      if (/^## /.test(line)) section = line.slice(3).trim();
      const m = TASK_LINE.exec(line);
      if (m) put.run(i + 1, 'task', m[2], m[1] === 'x' ? 1 : 0, section, line);
      else put.run(i + 1, 'text', null, null, section, line);
    });
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

const taskRaw = (row) => row.raw.replace(/^- \[( |x)\]/, `- [${row.done ? 'x' : ' '}]`);
export function renderTasksMd(db) {
  ensureSchema(db);
  return db.prepare('SELECT * FROM plan_lines ORDER BY pos').all().map((r) => (r.kind === 'task' ? taskRaw(r) : r.raw)).join('\n');
}

export const taskList = (db) => { ensureSchema(db); return db.prepare("SELECT task_id AS id, done, section FROM plan_lines WHERE kind = 'task' ORDER BY pos").all().map((r) => ({ id: r.id, done: Boolean(r.done), section: r.section })); };

export function setTaskStatus(db, id, status) {
  ensureSchema(db);
  const row = db.prepare("SELECT pos FROM plan_lines WHERE kind = 'task' AND task_id = ?").get(id);
  if (!row) throw new Error(`unknown task ${id}`);
  db.prepare('UPDATE plan_lines SET done = ? WHERE pos = ?').run(status === 'done' ? 1 : 0, row.pos);
}

/** Adds a task at the end of a section, with the next free number for its prefix; returns the new id. */
export function addTask(db, { section, prefix, text }) {
  ensureSchema(db);
  const nums = db.prepare("SELECT task_id FROM plan_lines WHERE kind = 'task' AND task_id LIKE ?").all(`${prefix}.%`).map((r) => Number(String(r.task_id).slice(prefix.length + 1).replace(/\D.*$/, ''))).filter(Number.isFinite);
  const id = `${prefix}.${(nums.length ? Math.max(...nums) : 0) + 1}`;
  const last = db.prepare("SELECT pos FROM plan_lines WHERE kind = 'task' AND section = ? ORDER BY pos DESC LIMIT 1").get(section)
    || db.prepare("SELECT pos FROM plan_lines WHERE section = ? AND raw LIKE '## %' ORDER BY pos LIMIT 1").get(section);
  if (!last) throw new Error(`unknown section ${section}`);
  const next = db.prepare('SELECT MIN(pos) AS p FROM plan_lines WHERE pos > ?').get(last.pos);
  const pos = next?.p ? (last.pos + next.p) / 2 : last.pos + 1;
  db.prepare('INSERT INTO plan_lines (pos, kind, task_id, done, section, raw) VALUES (?, ?, ?, 0, ?, ?)').run(pos, 'task', id, section, `- [ ] ${id} ${text}`);
  return id;
}

/** Is the file on disk still exactly what the database renders? If not, which line differs first? */
export function viewDrift(db, fileText) {
  const want = renderTasksMd(db).split('\n'), have = String(fileText).split('\n');
  for (let i = 0; i < Math.max(want.length, have.length); i++) {
    if (want[i] !== have[i]) return { drift: true, line: i + 1, firstDifference: `line ${i + 1}: database says "${String(want[i] ?? '').slice(0, 80)}", file says "${String(have[i] ?? '').slice(0, 80)}"` };
  }
  return { drift: false };
}

/** Replaces the text after the id of one task (progress notes, wording); the checkbox and the id stay. */
export function editTask(db, id, rest) {
  ensureSchema(db);
  const row = db.prepare("SELECT pos, raw FROM plan_lines WHERE kind = 'task' AND task_id = ?").get(id);
  if (!row) throw new Error(`unknown task ${id}`);
  const head = /^(- \[( |x)\] \S+)/.exec(row.raw)[1];
  db.prepare('UPDATE plan_lines SET raw = ? WHERE pos = ?').run(`${head} ${rest}`, row.pos);
}
