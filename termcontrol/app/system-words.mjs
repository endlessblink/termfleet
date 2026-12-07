// S2.161 design C: every line the system (not the bot, not Noam) puts in a chat is worded by its KIND when it is drawn, in the
// chat's language. The record keeps what was saved (often English, frozen when written); old rows come out Hebrew too, and no
// history is rewritten. Raw failure text stays in the record and the logs, never as his chat line.

const plain = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const clip = (s, n) => { const t = plain(s); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// The activity lines the bridge writes while a bot works (bot-run.mjs activityLine / describeShellCommand, and the narration labels).
const ACTIVITY = {
  'Thinking': 'חושב', 'Working': 'עובד', 'Reading files': 'קורא קבצים', 'Searching the web': 'מחפש ברשת', 'Using the browser': 'משתמש בדפדפן',
  'Checking something': 'בודק פרטים', 'Checking details': 'בודק פרטים', 'Checking who is working': 'בודק מי עובד',
  'Starting a terminal agent': 'פותח סוכן מסוף', 'Reading a terminal agent': 'קורא מסוכן מסוף', 'Reading terminal result': 'קורא מסוכן מסוף',
  'Sending to a terminal agent': 'שולח לסוכן מסוף', 'Sending to terminal agent': 'שולח לסוכן מסוף', "Waiting for a terminal agent's answer": 'מחכה לתשובה מסוכן מסוף',
  'Checking the app in a browser': 'בודק את האפליקציה בדפדפן', 'Running tests': 'מריץ בדיקות', 'Building and checking code': 'בונה ובודק קוד',
  'Installing packages': 'מתקין חבילות', 'Checking project changes': 'בודק שינויים בפרויקט', 'Saving project changes': 'שומר שינויים',
  'Searching project files': 'מחפש בקבצי הפרויקט', 'Reading project files': 'קורא קבצי פרויקט', 'Checking a web page or service': 'בודק שירות או דף אינטרנט',
  'Running a script': 'מריץ סקריפט', 'Editing files': 'עורך קבצים', 'Writing a file': 'כותב קובץ', 'Editing a file': 'עורך קובץ',
};

// The few English labels the chat always drew differently from the saved line.
const ENGLISH = { 'Checking something': 'Checking details', 'Reading a terminal agent': 'Reading terminal result', 'Sending to a terminal agent': 'Sending to terminal agent' };

/** One activity step, in the chat's language. "Running <x>" names a script file; any other command is just "a command". */
export function activityWords(text, he = true) {
  const s = plain(text).replace(/[….]+$/, '');
  // A line that is not one of the known kinds (a bot's own progress sentence) is shown exactly as written.
  if (!he) return ENGLISH[s] || plain(text);
  if (ACTIVITY[s]) return ACTIVITY[s];
  const run = /^Running (.+)$/.exec(s);
  if (run) { const what = run[1].trim(); return /^[\w.-]+\.[a-z0-9]{1,4}$/i.test(what) ? `מריץ ${what}` : 'מריץ פקודה'; }
  return plain(text);
}

/** A failure the chat no longer needs to show: the bot answered after it, or a newer failure says it again. */
export const staleFailure = (m, rows) => ['error', 'stuck'].includes(m?.role)
  && (rows || []).some((x) => Number(x?.at) > Number(m.at) && ((x.role === 'bot' && !x.side && (x.text || x.question)) || ['error', 'stuck'].includes(x.role)));

// A line the bridge wrote TO the bot about one of its helpers ("Your terminal agent for "<brief>" …") is shown to him by its kind.
const AGENT_NOTE = /^Your terminal agent for "([\s\S]*?)" (is waiting for Noam|has no recorded activity for (\d+) minutes|says it is blocked|has been working for (\d+) minutes|[^:]*?:)/;
/** The helper's short name from the brief a note quotes: his words, never the whole brief. */
export const briefName = (label) => {
  const s = plain(label).replace(/^[\p{L}]+\s*:\s*/u, '').replace(/^["“„']+/, '');
  const w = s.split(/["”]|[.;:(\n]/)[0].trim();
  return w.length > 40 ? `${w.slice(0, 40).replace(/\s+\S*$/, '')}…` : w;
};
/** A note to the bot about a helper that only repeats what the one home already shows. */
export const repeatsWaiting = (m) => m?.role === 'event' && AGENT_NOTE.exec(String(m.text || ''))?.[2] === 'is waiting for Noam';

/** The Hebrew line for a saved system row, by its kind (null when the row is not one of these kinds). */
export function systemLine(m, he = true) {
  if (!m) return null;
  if (m.role === 'reminder') {
    const minutes = Number(/after (\d+) minute/.exec(String(m.text || ''))?.[1]) || 0;
    return he ? `עוזר עדיין מחכה לתשובה שלך${minutes ? ` (${minutes} דקות)` : ''}.` : `A helper is still waiting for your answer${minutes ? ` (${minutes} minutes)` : ''}.`;
  }
  if (m.role === 'bot' && m.ownerHold) {
    const words = clip(m.ownerHold.words || /"([\s\S]*)"/.exec(String(m.question?.text || ''))?.[1] || '', 120);
    return he ? `לא הצלחתי להתחיל את ההודעה שלך "${words}". שום דבר לא ירוץ עד שתבחר.` : `I could not start your message "${words}". Nothing runs until you choose.`;
  }
  if (m.role === 'event') {
    const note = AGENT_NOTE.exec(String(m.text || ''));
    if (!note || !he) return null;
    const name = briefName(note[1]), kind = note[2];
    if (kind === 'is waiting for Noam') return `העוזר "${name}" מחכה לתשובה שלך.`;
    if (note[3]) return `העוזר "${name}" לא הראה פעילות כבר ${note[3]} דקות.`;
    if (kind === 'says it is blocked') return `העוזר "${name}" אומר שהוא תקוע.`;
    if (note[4]) return `העוזר "${name}" עובד כבר ${note[4]} דקות.`;
    return `נראה שהעוזר "${name}" נעצר.`;
  }
  if (m.role === 'needs-you') {
    if (!he) return null;
    if (/reply checks/i.test(String(m.text || ''))) return 'לא הצלחתי לכתוב תשובה שעוברת את הבדיקות, ולכן לא הוצג כלום. הבקשה שלך שמורה ואפשר לנסות שוב.';
    return /[֐-׿]/.test(String(m.text || '')) ? String(m.text) : 'הבוט עצר ומחכה לך. הבקשה שלך שמורה ואפשר לנסות שוב.';
  }
  if (m.role === 'error') return he ? 'הבוט לא הצליח לענות. אפשר לשלוח שוב.' : 'The bot could not answer. You can send it again.';
  if (m.role === 'stuck') return he ? 'נראה שהבוט נתקע. אפשר לשלוח שוב.' : 'The bot seems stuck. You can send it again.';
  return null;
}

/** The line a terminal question leaves once it is no longer waiting: his answer, or that it moved on. */
export function askTrace(m, { he = true, done = false, name = '' } = {}) {
  const start = /\btrust\b/i.test(String(m?.text || ''));
  if (done) return start ? (he ? `אישרת לעוזר "${name}" להתחיל.` : `You approved helper "${name}" to start.`) : (he ? `ענית לעוזר "${name}".` : `You answered helper "${name}".`);
  if (m?.terminalClosed) return he ? `המסוף של "${name}" נסגר.` : 'That terminal has been closed.';
  return he ? `העוזר "${name}" כבר לא מחכה.` : 'No longer open in the terminal.';
}

/** The line a held-message card leaves after his answer to it. */
export function heldTrace(card, { he = true, answer = '' } = {}) {
  const words = clip(card?.ownerHold?.words || /"([\s\S]*)"/.exec(String(card?.question?.text || ''))?.[1] || '', 120);
  const sent = /^(?:yes|כן)/i.test(plain(answer));
  return sent ? (he ? `שלחת לבוט: "${words}"` : `You sent it to the bot: "${words}"`) : (he ? `ביטלת: "${words}"` : `You dropped: "${words}"`);
}
