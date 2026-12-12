/**
 * What the phone's factory tab shows (Noam approved the design on 12 Dec 2026): decisions waiting for him, work in
 * progress, and what finished in the last day. When none of that exists the tab says plainly that the factory is
 * not working, instead of an empty floor. Pure: no DOM, no fetch, so it is tested on its own.
 */

const COLORS = ['#7aa6b8', '#c9a36a', '#a78bc9', '#7fb38a', '#d98f8f'];
const asDate = (value) => { const d = value ? new Date(value) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };
const dayKey = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
const hhmm = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/** One colour and letter per project, the same every time. */
export function projectMark(project) {
  const name = String(project || '?').trim() || '?';
  let hash = 0; for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  return { letter: name[0].toUpperCase(), color: COLORS[hash % COLORS.length] };
}

/** The floor's stations (Watchpost modules/factory/floor.js, schema factory-floor.v1) in plain words. */
const IN_PROGRESS = { build: 'בבנייה', queued: 'בבדיקה', inbox: 'בתור' };
const FINISHED = { published: 'שוחרר', 'needs-repair': 'נכשל, צריך תיקון' };

/** The floor's runs as rows. Watchpost keeps finished runs for 24 hours and gives them no time of their own. */
export function runsFromFloor(floor) {
  const runs = Array.isArray(floor?.runs) ? floor.runs : [];
  const row = (r, text) => ({ project: r.name || '', title: r.title || r.task || '', task: r.task || '', text, moving: r.motion === true });
  return {
    working: runs.filter((r) => IN_PROGRESS[r.station]).map((r) => row(r, IN_PROGRESS[r.station]))
      .sort((a, b) => Number(b.moving) - Number(a.moving)),
    finished: runs.filter((r) => FINISHED[r.station]).map((r) => row(r, FINISHED[r.station])),
  };
}

/** Watchpost's own factory questions waiting for him (/api/decisions?state=pending), as cards like the direct ones. */
export function watchpostQuestions(decisions) {
  const list = Array.isArray(decisions?.decisions) ? decisions.decisions : [];
  return list.filter((d) => d && /^(factory_question|inbox):/.test(String(d.id))).map((d) => ({
    id: d.id, via: 'watchpost', project: d.project || '', task: d.task_id || '', title: d.title || '', text: d.body || '',
    options: Array.isArray(d.options) ? d.options.filter((o) => o?.value !== 'comment') : [], recommended: null, at: d.created_at || null, state: 'pending',
  }));
}

/** The whole tab from the two answers it reads. cards = /api/factory/cards body or null; floor = Watchpost floor or null. */
export function factoryModel({ cards = null, floor = null, decisions = null, now = new Date() } = {}) {
  const all = Array.isArray(cards?.cards) ? cards.cards : [];
  const waiting = [...all.filter((c) => c.state === 'pending').map((c) => ({ ...c, via: 'termfleet' })), ...watchpostQuestions(decisions)];
  const today = dayKey(now);
  const doneToday = all.filter((c) => c.state === 'answered' && c.answer?.at && dayKey(asDate(c.answer.at)) === today)
    .map((c) => ({ project: c.project || '', title: c.title, result: c.answer.label || 'נענה', time: hhmm(asDate(c.answer.at)) }));
  const { working: jobs, finished } = runsFromFloor(floor);
  doneToday.push(...finished.map((r) => ({ project: r.project, title: r.title, result: r.text, time: '' })));
  const lastCard = all.filter((c) => !/^test/i.test(String(c.id))).map((c) => asDate(c.at)).filter(Boolean).sort((a, b) => b - a)[0] || null;
  let state;
  if (waiting.length) state = { kind: 'waiting', text: waiting.length === 1 ? 'החלטה אחת מחכה לך' : `${waiting.length} החלטות מחכות לך` };
  else if (jobs.some((j) => j.moving)) { const n = jobs.filter((j) => j.moving).length; state = { kind: 'working', text: n === 1 ? 'עבודה אחת רצה' : `${n} עבודות רצות` }; }
  else if (jobs.length) state = { kind: 'idle', text: 'עומד' };
  else state = { kind: 'idle', text: 'עומד' };
  const reached = { cards: cards !== null, floor: floor !== null, decisions: decisions !== null };
  return { state, waiting, jobs, doneToday, idle: !waiting.length && !jobs.some((j) => j.moving), lastCard, reached };
}
