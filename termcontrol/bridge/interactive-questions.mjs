import { markQuestionResolutions, markRepeatedQuestions, markWithdrawnQuestions, needsLink } from './bot-questions.mjs';
import { interactiveQuestion, normalizeInteractiveAnswer } from '../app/interactive-question-contract.mjs';

/** Use full durable history before pagination; card and notification use this view. */
export function projectInteractiveQuestions(messages) {
  return markRepeatedQuestions(markWithdrawnQuestions(markQuestionResolutions(messages)))
    .map(interactiveQuestion).filter(Boolean);
}

/**
 * Call synchronously immediately before appending the operator message, after
 * existing sendId replay handling. Append returned answerTo/text/questionAnswer
 * to the existing log and use the existing continuation queue exactly once.
 * This function neither appends nor runs an agent, and never grants approval.
 */
export function validateInteractiveAnswer(messages, questionId, answer) {
  const question = projectInteractiveQuestions(messages).find(item => item.id === questionId);
  const normalized = normalizeInteractiveAnswer(question, answer);
  if (!normalized.ok) return normalized;
  const original = messages.find(message => message.id === questionId && message.role === 'bot');
  if (needsLink(original.question)) return { error: 'This question needs its preview link before you can answer.', code: 'preview-required' };
  return normalized;
}
