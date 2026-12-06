import { recoverProgressQuestions } from './bot-questions.mjs';

/**
 * The state of every question, read from the stored rows of its chat and from nothing else. This is the ONLY reader: the
 * card on the screen, the answer check, the waiting list, notifications, the bot's own context and every gate use it.
 *
 * Only Noam closes a question (25 Nov, "like Claude Code"): a message he typed in this chat is the reply to whatever is
 * open (an approval waits for its own answer), a tap or an answer on the card is the reply to that card, and an explicit dismissal closes it without a reply.
 * A routine, a system note, an event, another agent or the bot itself never does: the row's origin is checked. A row
 * saved before origins were stored (2 Nov) closes only the question it names.
 */
const present = (value) => typeof value === 'string' && value.trim().length > 0;
// A question whose answers are a consent (approve, allow, yes, no...) holds an action back. Words typed about something else never
// release it: it stays open for a tap or an answer on the card itself (9 Nov rule, kept).
const CONSENT_OPTION = /^\s*(?:approve|allow|yes|no|decline|deny|reject|go ahead|not now|not yet|confirm|אשר|אפשר|כן|לא|דחה|עוד לא)\b/i;
export const consentQuestion = (question) => (question?.options || []).some((option) => CONSENT_OPTION.test(String(option)));
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

/** Who made a management resolution. Audited rows name a channel, never a person. */
function resolutionSource(row) {
  if (!Object.hasOwn(row, 'audit')) return 'owner';
  const a = row.audit;
  return a?.version === 1 && a.actor === 'unknown' && a.operation === row.resolution && typeof a.requestId === 'string'
    && UUID.test(a.requestId) && ['authenticated-control', 'internal'].includes(a.channel) ? a.channel : 'unknown';
}

/** @returns {{id,question,row,state:'pending'|'answered'|'dismissed',source,receipt,text,ambiguous}[]} in the order asked */
export function questionStates(messages) {
  const rows = recoverProgressQuestions(messages), counts = new Map(), states = new Map();
  for (const row of rows) if (row?.role === 'bot' && row.question) counts.set(row.id, (counts.get(row.id) || 0) + 1);
  const close = (s, state, source, row, text = '') => Object.assign(s, { state, source, receipt: row.id, text });
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    if (row.role === 'bot' && row.question) {
      if (!states.has(row.id)) states.set(row.id, { id: row.id, question: row.question, row, state: 'pending', source: null, receipt: null, text: '', ambiguous: !present(row.id) || counts.get(row.id) !== 1 });
    } else if (row.role === 'question-resolution') {
      const s = states.get(row.questionId);
      if (!s || s.ambiguous || !present(row.id)) continue;
      const source = resolutionSource(row);
      if (row.resolution === 'reopened') { if (s.state === 'dismissed' && source !== 'unknown' && Object.hasOwn(row, 'audit')) Object.assign(s, { state: 'pending', source: null, receipt: null, text: '' }); }
      else if (row.resolution === 'answered' || (row.resolution === 'dismissed' && s.source !== 'answerTo')) close(s, row.resolution, source, row);
    } else if (row.role === 'operator') {
      if (row.from || row.goAheadTo || row.listTo || row.deleted?.cancelled === true || ![undefined, 'owner'].includes(row.origin)) continue;
      const named = states.get(row.answerTo), quoted = row.origin === 'owner' ? states.get(row.replyTo?.id ?? row.replyTo) : null;
      if (named && !named.ambiguous && !row.replyTo && present(row.id) && present(row.text)) close(named, 'answered', 'answerTo', row, row.text);
      else if (quoted && !quoted.ambiguous && quoted.state === 'pending') close(quoted, 'answered', 'typed-reply', row, row.text);
      // A tap speaks about its own card only; what he types speaks about everything that was open when he typed it.
      if (row.origin === 'owner' && !row.replyTo && !row.questionAnswer && present(row.id))
        for (const s of states.values()) if (s.state === 'pending' && !s.ambiguous && !consentQuestion(s.question)) close(s, 'answered', 'typed-reply', row, row.text);
    }
  }
  return [...states.values()];
}

/** The rows with each question's state on its card. An open card carries no mark that could close or hide it. */
export function withQuestionStates(messages) {
  const rows = recoverProgressQuestions(messages), states = new Map(questionStates(rows).map((s) => [s.id, s]));
  return rows.map((row) => {
    if (row?.role === 'operator' && states.get(row.answerTo)?.state === 'pending') { const { answerTo, ...said } = row; return said; } // it did not answer that card
    if (row?.role !== 'bot' || !row.question) return row;
    const s = states.get(row.id);
    if (s.ambiguous) return { ...row, repeated: true }; // two cards with one identity: neither can be answered, so neither is drawn open
    const { questionResolution, ...card } = row;
    if (s.state !== 'pending') return { ...card, questionResolution: { state: s.state, source: s.source, id: s.receipt, text: s.text } };
    const { withdrawn, repeated, duplicate, ...open } = card;
    return open;
  });
}

/** Everything that waits for Noam in this chat: open questions and live terminal prompts. Anything unclear throws: a gate never reads doubt as clear. */
export function pendingChatQuestions(chat) {
  const terminal = [];
  for (const row of chat) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Invalid chat row');
    if (row.role === 'terminal-ask' && row.settled !== true) {
      if (!present(row.id)) throw new Error('Missing terminal question identity');
      terminal.push(row.id);
    }
  }
  const states = questionStates(chat);
  if (states.some((s) => s.ambiguous)) throw new Error('Ambiguous question identity');
  // S2.160: a card about one of his held messages gates only that message (it never runs before his tap); it is not the bot's
  // question, so it never holds back the bot's other work. It still shows as "Needs you" and in the waiting list.
  return [...new Set([...states.filter((s) => s.state === 'pending' && !s.row.ownerHold).map((s) => s.id), ...terminal])];
}
