/**
 * Phone notification wording (Noam 12-15 Dec 2026, design ג: one summary that updates in place).
 *
 * Every phone notice passes through here once, so the phone only ever sees short, plain Hebrew:
 * one line for what happened and, when needed, one line for what to do. No ids, no counts of
 * internal jobs, no English system words. The sources keep their own wording for chats, logs
 * and the desktop; only what reaches the phone is rewritten.
 *
 * kind decides how the phone shows it (termcontrol/app/sw.js):
 *   waits    - a loud line in the one summary notification (something waits for Noam)
 *   finished - a quiet line in the summary (a bot answered or finished)
 *   stopped  - its own loud notification, never folded (compass rule 3: every stop reaches him once)
 *   info     - its own quiet notification (usage)
 * null means housekeeping: it stays off the phone and is kept in the health record instead.
 */
export const PHONE_KINDS = new Set(['waits', 'finished', 'stopped', 'info']);

const clip = (text, size) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, size);
const words = (kind, title, body = '') => ({ kind, title: clip(title, 80), body: clip(body, 240) });

// Housekeeping notices: nothing for Noam to do, the system watches them itself.
const HOUSEKEEPING = [
  /^TermControl: the bridge is running but its self-check went silent$/,
  /^TermControl: an automatic action did not finish cleanly$/,
  /^TermControl: bot browsers are building up$/,
  /^TermControl: the plan file was edited by hand$/,
  /^TermControl: the task database fell out of step/,
  /^TermControl: the outside health watcher stopped$/,
  /^TermControl: an alarm failed its daily drill$/,
  /: a control tag leaked into a reply$/,
  /: a reply promised a check time$/,
  /^TermFleet found something$/,
];

const RULES = [
  [/^TermControl: the chat bridge is down$/, () => words('stopped', 'הבוטים לא זמינים כרגע', 'המחשב בבית לא עונה. כדאי לבדוק שהוא דלוק.')],
  [/^TermControl: a delivery was cut off and never confirmed$/, () => words('stopped', 'הודעה לא נמסרה עד הסוף', 'כדאי לבדוק בצ׳אט של הבוט אם צריך לשלוח אותה שוב.')],
  [/^TermControl: a helper result has not reached its bot$/, (m, note) => {
    const bot = /result for (.+?) remains/.exec(note.body || '')?.[1];
    return words('stopped', bot ? `תוצאה לא הגיעה ל${bot}` : 'תוצאה של עוזר לא הגיעה לבוט', 'כדאי לבדוק בצ׳אט של הבוט.');
  }],
  [/^TermControl: automatic actions are paused$/, () => words('stopped', 'TermFleet בהפסקה', 'הבוטים לא יעדכנו אותך עד שהוא ימשיך.')],
  [/^TermFleet background work is paused$/, () => words('stopped', 'TermFleet בהפסקה', 'הבוטים לא יעדכנו אותך עד שהוא ימשיך.')],
  [/^TermFleet self-test failed$/, () => words('stopped', 'בדיקת הבוטים נכשלה', 'ייתכן שבוטים לא יענו. כדאי לבדוק.')],
  [/^(.+): an agent finished and you were not told$/, (m) => words('finished', `${m[1]} סיים`)],
  [/^(.+) could not answer$/, (m) => words('stopped', `${m[1]} נתקע`, 'הוא לא הצליח לענות. אפשר לנסות שוב מהצ׳אט.')],
  [/^(.+) needs you$/, (m, note) => words('waits', `${m[1]} מחכה לך`, note.body)],
  [/^(\d+) agents are waiting for you$/, (m) => words('waits', `${m[1]} עוזרים מחכים לך`)],
  [/^(.+) is waiting for you$/, (m, note) => words('waits', `טרמינל ${m[1]} מחכה לך`, String(note.body || '').split('\n')[0])],
  [/^Usage limit near$/, (m, note) => words('info', `המכסה של ${provider(note.body)} כמעט נגמרה`, 'עבודה חדשה עליו ממתינה לאיפוס. המודל השני זמין.')],
  [/^Usage at 80%$/, (m, note) => words('info', `נוצלו 80% מהמכסה של ${provider(note.body)}`, 'כדאי לחסוך עד האיפוס.')],
];
const provider = (body) => (/^(Claude|GPT)\b/.exec(String(body || ''))?.[1]) || 'המודל';

/** note: { title, body, url, kind? } -> { kind, title, body } or null (housekeeping, not for the phone). */
export function phoneWords(note = {}) {
  const title = String(note.title || '');
  if (HOUSEKEEPING.some((re) => re.test(title))) return null;
  for (const [re, make] of RULES) { const m = re.exec(title); if (m) return make(m, note); }
  // Already worded by its source (new sources set kind and write Hebrew themselves).
  if (PHONE_KINDS.has(note.kind)) return words(note.kind, title, note.body);
  const url = String(note.url || '');
  // A factory card: a decision waits for him.
  if (url === '/#factory') return words('waits', 'החלטה מחכה לך', title);
  // A bot's own message (its name is the title): it asked him something, or it answered.
  if (/^\/#[\w-]+:/.test(url)) return note.ask === true ? words('waits', `${title} מחכה לך`, note.body) : words('finished', `${title} ענה`, note.body);
  return words('info', title, note.body);
}
