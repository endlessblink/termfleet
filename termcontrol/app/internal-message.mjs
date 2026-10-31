import { isInternalCheckError } from './internal-check-state.mjs';
// Presentation only. This never settles a question or changes request authority.
export function internalMessageHtml(message, { esc, ui, when = '', currentFailure = null, questionIds = new Set() }) {
  if (!message || message.question || message.checklist) return null;
  const attributed = message.from?.kind === 'agent' && message.from.id === 'termfleet-repair'
    && message.from.name === 'TermFleet repair';
  const coordination = message.role === 'coordination' && attributed;
  const task = message.role === 'event' && message.agentTask === true && attributed;
  const historical = isInternalCheckError(message)
    && message.text === 'Coordination stopped before execution: this conversation is not ready.';
  const failure = isInternalCheckError(message) && message.coordinationFailure;
  if (!coordination && !task && !historical && !failure) return null;
  let summary = coordination ? ui('Internal agent coordination', 'תיאום פנימי בין סוכנים')
    : task ? ui('Internal agent task', 'משימה פנימית לסוכן')
    : ui('Internal check did not start', 'הבדיקה הפנימית לא התחילה');
  const diagnostic = (historical || failure) ? currentFailure || message.coordinationFailure : null;
  const codes = diagnostic?.guardCodes.filter(code => typeof code === 'string') || [];
  if (codes.includes('pending-question')) summary += ui(' — waiting for your answer to an existing question', ' — ממתין לתשובתך לשאלה קיימת');
  else if (codes.includes('context-full')) summary += ui(' — the conversation is full', ' — השיחה מלאה');
  else if (codes.includes('question-coverage-unavailable')) summary += ui(' — existing questions could not be checked', ' — לא ניתן היה לבדוק את השאלות הקיימות');
  else if (codes.includes('identity-or-idle-state-changed')) summary += ui(' — the conversation changed or is busy', ' — השיחה השתנתה או עדיין עובדת');
  else if (codes.includes('signed-out')) summary += ui(' — the provider needs sign-in', ' — נדרשת התחברות לספק');
  else if (codes.includes('brain-missing')) summary += ui(' — the provider is unavailable', ' — הספק אינו זמין');
  else if (codes.includes('folder-missing')) summary += ui(' — the working folder is unavailable', ' — תיקיית העבודה אינה זמינה');
  else if (codes.includes('disk-full')) summary += ui(' — storage is full', ' — האחסון מלא');
  else if (codes.includes('terminals-down')) summary += ui(' — terminals are unavailable', ' — המסופים אינם זמינים');
  const ids = Array.isArray(diagnostic?.pendingQuestionIds) ? diagnostic.pendingQuestionIds.filter(id => typeof id === 'string') : [];
  const metadata = [codes.length ? `Checks: ${codes.join(', ')}` : '', ids.length ? `Question IDs: ${ids.join(', ')}` : ''].filter(Boolean).join('\n');
  const questionId = codes.includes('pending-question') ? ids.find(id => questionIds.has(id)) : null;
  const action = questionId ? `<button type="button" data-internal-question-jump="${esc(questionId)}">${esc(ui('Open existing question', 'פתיחת השאלה הקיימת'))}</button>`
    : codes.includes('pending-question') ? `<p>${esc(ui('The existing question is not present in the displayed chat. It has not been answered or removed.', 'השאלה הקיימת אינה מופיעה בשיחה המוצגת. היא לא נענתה ולא הוסרה.'))}</p>` : '';
  return `<div class="bot-note internal-message-note" dir="auto"><span>${esc(summary)}</span>${attributed ? ` · ${esc(message.from.name)}` : ''}${when ? ` · <bdi>${esc(when)}</bdi>` : ''}${action}<details class="internal-message" data-detail-key="${esc(message.id || '')}"><summary>${esc(ui('Details', 'פרטים'))}</summary><div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(message.text || '')}${metadata ? `\n\n${esc(metadata)}` : ''}</div></details></div>`;
}
