import { isInternalCheckError } from './internal-check-state.mjs';
import { taskCardHtml } from './task-card.mjs';
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const reference = value => typeof value === 'string' && value.length > 0 && value.length <= 128;
// Hash verification belongs to the host review operation. These are presentation
// shape checks only; rendering the event creates no answer or delivery authority.
function reportKind(message, attributed) {
  if (message.role !== 'event' || typeof message.text !== 'string') return null;
  const helper = message.helperObservation;
  if (helper?.version === 1 && digest(helper.eventId) && digest(helper.resultDigest)
    && message.id === `helper-observation-${helper.eventId}` && message.text.length <= 420
    && message.from?.kind === 'agent' && reference(message.from.id) && message.from.name === 'Helper'
    && reference(helper.parentIdentity?.generationId) && reference(helper.parentIdentity?.ownerMessageId)
    && ['codex', 'claude'].includes(helper.parentIdentity?.provider)
    && Array.isArray(helper.questionIds) && helper.questionIds.length > 0 && helper.questionIds.every(reference)
    && ['he', 'en'].includes(helper.language) && typeof helper.truncated === 'boolean'
    && !message.coordinationReport && !message.coordinationObservation && !message.coordinationReportReview) return 'helper-observation';
  if (!attributed) return null;
  const held = message.coordinationReport, review = message.coordinationReportReview;
  const observation = message.coordinationObservation;
  if (!held && !review && observation?.version === 1 && uuid(observation.coordinationTurnId)) return 'automatic-observation';
  if (held && review) return null;
  if (held?.version === 1 && held.kind === 'held' && uuid(held.reportId)
    && digest(held.digest) && digest(held.textSha256) && reference(held.botId)
    && reference(held.generationId) && held.provider === 'codex' && reference(held.ownerMessageId)
    && uuid(held.coordinationTurnId) && Array.isArray(held.requestIds) && held.requestIds.every(reference)
    && Number.isSafeInteger(held.since) && Number.isSafeInteger(held.finishedAt) && held.finishedAt >= held.since
    && (held.stopId === null || reference(held.stopId)) && Array.isArray(held.requestBindings)
    && held.requestBindings.every(binding => binding && reference(binding.id) && reference(binding.source) && reference(binding.msgId))) return 'held';
  if (review?.version === 1 && review.kind === 'observation' && uuid(review.reportId)
    && digest(review.digest) && reference(review.sourceMessageId) && Number.isSafeInteger(review.reviewedAt)) return 'observation';
  return null;
}
// Presentation only. This never settles a question or changes request authority.
export function internalMessageHtml(message, { esc, ui, when = '', currentFailure = null, questionIds = new Set(), taskUi = ui, taskFacts = null }) {
  if (!message || message.question || message.checklist) return null;
  const attributed = message.from?.kind === 'agent' && message.from.id === 'termfleet-repair'
    && message.from.name === 'TermFleet repair';
  const report = reportKind(message, attributed);
  const coordination = message.role === 'coordination' && attributed;
  const task = message.role === 'event' && message.agentTask === true && attributed;
  const helperResult = message.role === 'event' && /^[a-f0-9]{64}$/.test(message.helperEventId || '');
  const historical = isInternalCheckError(message)
    && message.text === 'Coordination stopped before execution: this conversation is not ready.';
  const failure = isInternalCheckError(message) && message.coordinationFailure;
  const historicalHeld = message.role === 'error'
    && message.text === 'Coordination returned an unchecked delivery report; it is held for verification.';
  if (!coordination && !task && !helperResult && !historical && !failure && !historicalHeld && !report) return null;
  let summary = ['held','automatic-observation','helper-observation'].includes(report) ? ui('Agent report', 'דיווח מהסוכן') : report === 'observation' ? ui('Reviewed evidence report — live personal flow not verified', 'דיווח ראיות שנבדק — התהליך האישי החי לא אומת') : (historicalHeld || report === 'held') ? ui('Repair report awaiting review', 'דיווח תיקון ממתין לבדיקה') : coordination ? ui('Internal agent coordination', 'תיאום פנימי בין סוכנים')
    : task ? ui('Internal agent task', 'משימה פנימית לסוכן')
    : helperResult ? ui('Helper result received', 'התקבלה תוצאה מהעובד')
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
  if (helperResult) return taskCardHtml(message, { ui: taskUi, facts: taskFacts });
  if (report) {
    const helperUi = (en, he) => message.helperObservation?.language === 'he' ? he : en;
    const attribution = report === 'helper-observation'
      ? helperUi('The helper’s own result, not yet checked. The existing question is still open.', 'התוצאה במילים של הסוכן, שטרם נבדקה. השאלה הקיימת עדיין פתוחה.')
      : report === 'automatic-observation'
      ? ui('TermFleet repair', 'תיאום TermFleet')
      : report === 'observation'
      ? ui('Externally reviewed quoted evidence from TermFleet repair. This does not verify the live personal flow.', 'ראיות מצוטטות מתיאום TermFleet שנבדקו בנפרד. אין בכך אימות של התהליך האישי החי.')
      : ui('Report from TermFleet repair awaiting independent review.', 'דיווח מתיאום TermFleet הממתין לבדיקה נפרדת.');
    const renderReportText = (text) => esc(text)
      .replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/view\/)[^\s)]+)\)/g, (_, label, href) => `<a class="msg-link" href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    const quote = `<blockquote style="white-space:pre-wrap;overflow-wrap:anywhere">${renderReportText(message.viewText || message.text)}</blockquote>`;
    const review = message.coordinationReportReview;
    const visibleAttribution = report === 'held' ? ui('Report from TermFleet repair.', 'דיווח מתיאום TermFleet.') : attribution;
    const visible = `<p>${esc(visibleAttribution)}</p>${quote}`;
    const detail = report === 'helper-observation'
      ? esc(helperUi('Quoted result preview; checking is still owed. This does not approve or continue any work.', 'תצוגה מקדימה מצוטטת של התוצאה; הבדיקה עדיין נדרשת. אין בכך אישור או המשך של עבודה.')
        + (message.helperObservation.truncated ? helperUi(' The full result is retained for checking.', ' התוצאה המלאה נשמרת לבדיקה.') : '')
        + `\nHelper event: ${message.helperObservation.eventId}\nResult digest: ${message.helperObservation.resultDigest}`)
      : report === 'automatic-observation'
      ? esc(ui('Automatically published agent observation; not independently verified.', 'דיווח סוכן שפורסם אוטומטית; לא נבדק באופן עצמאי.')+`\nCoordination turn: ${message.coordinationObservation.coordinationTurnId}`)
      : report === 'observation'
      ? esc(`Report ID: ${review.reportId}\nDigest: ${review.digest}\nSource message: ${review.sourceMessageId}\nReviewed at: ${review.reviewedAt}`)
      : `<p>${esc(attribution)}</p><p>${esc(ui('Not an independently verified delivery or approval.', 'אין זה אישור או מסירה שאומתו באופן עצמאי.'))}</p>${esc(`Report ID: ${message.coordinationReport.reportId}\nDigest: ${message.coordinationReport.digest}`)}`;
    return `<div class="bot-note internal-message-note" dir="auto"><span>${esc(summary)}</span>${when ? ` · <bdi>${esc(when)}</bdi>` : ''}${visible}<details class="internal-message" data-detail-key="${esc(message.id || '')}"><summary>${esc(ui('Details', 'פרטים'))}</summary><div style="white-space:pre-wrap;overflow-wrap:anywhere">${detail}</div></details></div>`;
  }
  return `<div class="bot-note internal-message-note" dir="auto"><span>${esc(summary)}</span>${attributed ? ` · ${esc(message.from.name)}` : ''}${when ? ` · <bdi>${esc(when)}</bdi>` : ''}${action}<details class="internal-message" data-detail-key="${esc(message.id || '')}"><summary>${esc(ui('Details', 'פרטים'))}</summary><div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(message.text || '')}${metadata ? `\n\n${esc(metadata)}` : ''}</div></details></div>`;
}
