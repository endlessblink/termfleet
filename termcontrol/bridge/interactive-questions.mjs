import { markQuestionResolutions, markRepeatedQuestions, markWithdrawnQuestions, needsLink } from './bot-questions.mjs';
import { pendingChatQuestions } from './continuation-review-observer.mjs';
import { interactiveQuestion, normalizeInteractiveAnswer } from '../app/interactive-question-contract.mjs';

/** Use full durable history before pagination; card and notification use this view. */
export function projectInteractiveQuestions(messages) {
  const reconciled = markQuestionResolutions(messages);
  let strictPending = new Set();
  if (reconciled.some(row => row.questionResolution?.source === 'legacy-exact-choice')) {
    try { strictPending = new Set(pendingChatQuestions(messages)); }
    catch { /* Ambiguous history cannot reopen an inferred closed card. */ }
  }
  const explicit = reconciled.map(row => {
    if (row.questionResolution?.source !== 'legacy-exact-choice' || !strictPending.has(row.id)) return row;
    // An adjacent option string is not an answer to this original question.
    // Match the retained card and readiness guard without creating an answer.
    const { questionResolution, ...original } = row;
    return original;
  });
  return markRepeatedQuestions(markWithdrawnQuestions(explicit)).map(interactiveQuestion).filter(Boolean);
}

/**
 * Call synchronously immediately before appending the operator message, after
 * existing sendId replay handling. Append returned answerTo/text/questionAnswer
 * to the existing log and use the existing continuation queue exactly once.
 * This function neither appends nor runs an agent, and never grants approval.
 */
export function validateInteractiveAnswer(messages, questionId, answer) {
  if (messages.filter(row => row?.role === 'bot' && row.question && row.id === questionId).length !== 1)
    return { error: 'That question no longer has an unambiguous original.', code: 'unknown-question' };
  const question = projectInteractiveQuestions(messages).find(item => item.id === questionId);
  const normalized = normalizeInteractiveAnswer(question, answer);
  if (!normalized.ok) return normalized;
  const original = messages.find(message => message.id === questionId && message.role === 'bot');
  if (needsLink(original.question)) return { error: 'This question needs its preview link before you can answer.', code: 'preview-required' };
  return normalized;
}
