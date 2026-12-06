import { needsLink, isSystemQuestionCard } from './bot-questions.mjs';
import { questionStates, withQuestionStates } from './question-state.mjs';
import { interactiveQuestion, normalizeInteractiveAnswer } from '../app/interactive-question-contract.mjs';

/** Use full durable history before pagination; card, list and notification use this view. */
export function projectInteractiveQuestions(messages) {
  const unclear = new Set(questionStates(messages).filter(s => s.ambiguous).map(s => s.id));
  return withQuestionStates(messages).filter(row => !unclear.has(row?.id)).map(interactiveQuestion).filter(Boolean);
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
  if (!isSystemQuestionCard(original) && needsLink(original.question)) return { error: 'This question needs its preview link before you can answer.', code: 'preview-required' };
  return normalized;
}
