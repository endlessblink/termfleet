// MASTER_PLAN.md as a generated view (S2.34): a clean task table from the task database plus the reviewed carried entries. The old journal is kept whole in docs/plan-review/archive.
import { taskList, planDigest, planProgressText } from '../../termcontrol/bridge/task-door.mjs';
const COLUMNS = '| ID | Lane | Task | Status | Priority | Deps | Source |';

/** The text of a task line without its id and without leading "(...)" progress notes, cut at the first sentence. */
export function titleOf(raw) {
  let t = String(raw || '').replace(/^- \[( |x)\]\s+\S+\s*/, '').trim();
  for (;;) {
    if (!t.startsWith('(')) break;
    let depth = 0, end = -1;
    for (let i = 0; i < t.length; i++) { if (t[i] === '(') depth++; else if (t[i] === ')') { depth--; if (depth === 0) { end = i; break; } } }
    if (end < 0) break;
    t = t.slice(end + 1).trim();
  }
  const first = t.split(/(?<=[.!?])\s/)[0] || t;
  return first.replace(/\|/g, '/').slice(0, 150).trim();
}

/** The board only reads ids shaped like LETTERS-NUMBER (S2-18, TFWP-01); "S2.18" becomes "S2-18" and anything odd becomes OLD-n. */
export function boardId(id) {
  const sfx = /^([A-Za-z]\d*)\.(\d+)([a-z])$/.exec(String(id || ''));   // S2.6a becomes S2A-6 (the board only reads LETTERS-NUMBER)
  if (sfx) return `${sfx[1]}${sfx[3]}`.toUpperCase() + `-${sfx[2]}`;
  const t = String(id || '').replace(/\./g, '-').replace(/[^A-Za-z0-9-]/g, '').replace(/-{2,}/g, '-').replace(/^-|-$/g, '').toUpperCase();
  const m = /^([A-Z][A-Z0-9]*)-(\d+)$/.exec(t);
  if (m) return t;
  const loose = /^([A-Z][A-Z0-9]*(?:-[A-Z0-9]*[A-Z][A-Z0-9]*)*)-(\d+)$/.exec(t);
  if (loose) return `${loose[1].replace(/-/g, '')}-${loose[2]}`;
  if (/^\d/.test(t)) return `T${t}`.replace(/^T(\d+)-(\d+)$/, 'T$1-$2');
  return `LEGACY-${BigInt(`0x${planDigest(String(id)).slice(0, 14)}`).toString()}`;
}
const lane = (s) => String(s || 'Plan').replace(/\s*[—-].*$/, '').replace(/\|/g, '/').trim() || 'Plan';

/** Grouping: a note "LANE Reliability path" puts that task in its own lane in the table (Watchpost reads the Lane column as is); otherwise the section's lane. */
export function laneOf(notes, fallback) {
  let lane = fallback;
  for (const note of notes || []) {
    const m = /^LANE\s+([^|\n]{1,40})$/i.exec(String(note).trim());
    if (m) lane = m[1].trim();   // the last LANE note wins, so a wrong one can be corrected
  }
  return lane;
}

/** Watchpost's Lanes screen draws "### Delivery Lines" blocks, not the table's Lane column: one line per LANE-note lane, tasks ordered by their DEPENDS ON chain. */
export function deliveryLinesBlock(entries) {
  const lanes = new Map();
  for (const e of entries) if (e.named) { if (!lanes.has(e.lane)) lanes.set(e.lane, []); lanes.get(e.lane).push(e); }
  if (!lanes.size) return [];
  const out = ['### Delivery Lines', ''];
  let n = 0;
  for (const [name, list] of lanes) {
    const ids = new Set(list.map(e => e.id)), depth = new Map();
    const dep = (e, seen = new Set()) => { if (depth.has(e.id)) return depth.get(e.id); if (seen.has(e.id)) return 0; seen.add(e.id); const d = e.deps.filter(x => ids.has(x)).reduce((m, x) => Math.max(m, 1 + dep(list.find(y => y.id === x), seen)), 0); depth.set(e.id, d); return d; };
    const ordered = list.map((e, i) => ({ e, i, d: dep(e) })).sort((a, b) => a.d - b.d || a.i - b.i).map(x => x.e.id);
    out.push(`${++n}. **LINE ${String.fromCharCode(64 + n)} - ${name}**`, `   Sequence: ${ordered.join(', ')}`, '');
  }
  return out;
}

/** Order between tasks: a note "DEPENDS ON S2.35, S2.31" on a task becomes its Deps cell (board ids; unknown ids are dropped). */
export function depsOf(notes, known) {
  let out = [];
  for (const note of notes || []) {
    const m = /^DEPENDS ON\s+([A-Za-z0-9.,\s-]+)$/i.exec(String(note).trim());
    if (!m) continue;
    out = [];   // the last DEPENDS ON note replaces earlier ones ("DEPENDS ON -" clears), so a wrong one can be corrected
    for (const raw of m[1].split(',')) { const id = boardId(raw.trim()); if (known.has(id) && !out.includes(id)) out.push(id); }
  }
  return out.length ? out.join(', ') : '-';
}

export function renderMasterPlan(db, { carried = [], now = new Date().toISOString().slice(0, 10), generation } = {}) {
  if (!Array.isArray(carried) || carried.some(c => !c || typeof c !== 'object' || Array.isArray(c) || typeof c.id !== 'string')) throw Error('Invalid canonical carried entries');
  const tasks = taskList(db);
  const rows = [];
  const known = new Set(tasks.map(t => boardId(t.id)));
  for (const t of tasks) {
    const open = !t.done;
    const hot = /^S[12]\./.test(t.id);
    rows.push([boardId(t.id), laneOf(t.notes, lane(t.section)),`${titleOf(t.raw) || t.id}${t.notes.length ? ` — ${planProgressText(t.notes)}` : ''}`, t.state, open && hot ? 'P1' : 'P2', depsOf(t.notes, known), t.id]);
  }
  carried.filter(c => !c.archived).forEach(c => rows.push([`CARRIED-${BigInt(`0x${planDigest({id:c.id,title:c.title ?? null,what:c.what ?? null}).slice(0,14)}`).toString()}`, 'Carried from the old plan', String(c.title || c.reason || c.id).replace(/[\r\n|]/g, '/').slice(0, 150), c.state === 'Working' ? 'Working' : 'Review', 'P2', '-', c.id.replace(/[\r\n|]/g, '/') ]));
  const seen = new Set();
  rows.forEach(r => { if (seen.has(r[0])) throw Error(`Ambiguous generated identity ${r[0]}`); seen.add(r[0]); });
  const open = rows.filter((r) => r[3] !== 'Done').length;
  return [
    '# TermFleet — master plan',
    '',
    ...(generation === undefined ? [] : [`<!-- termfleet-plan-generation:${generation}; current evidence view -->`]),
    `<!-- generated by scripts/plan-generate.mjs from the task database (${now}); do not edit by hand: use scripts/plan-door.mjs -->`,
    `This file is **generated** from the task database. ${rows.length} tasks, ${open} not done.`,
    'Change a task only with `node scripts/plan-door.mjs` (status, add, edit); this file is rewritten from the database after every change and a hand edit raises an alarm.',
    'The old dated journal (313 entries, everything that was here before 2 Nov 2026) is kept whole in `docs/plan-review/archive/MASTER_PLAN-journal-2026-11-02.md`; entries that were not reviewed yet stay there and are brought back one by one when reviewed (`docs/plan-review/`).',
    '',
    COLUMNS,
    '|----|------|------|--------|----------|------|--------|',
    ...rows.map((r) => `| ${r.join(' | ')} |`),
    '',
    ...deliveryLinesBlock(tasks.map(t => ({ id: boardId(t.id), lane: laneOf(t.notes, ''), named: laneOf(t.notes, '') !== '', deps: depsOf(t.notes, known).split(', ').filter(x => x !== '-') }))),
  ].join('\n');
}

/** Reads the generated table back into rows (used by the checks). */
export function parseTable(md) {
  return md.split('\n').filter((l) => /^\| \S/.test(l) && !l.startsWith('| ID') && !l.startsWith('|--')).map((l) => {
    const c = l.slice(1, -1).split(' | ').map((x) => x.trim());
    return { id: c[0], lane: c[1], task: c[2], status: c[3], priority: c[4], deps: c[5], source: c[6] };
  });
}
