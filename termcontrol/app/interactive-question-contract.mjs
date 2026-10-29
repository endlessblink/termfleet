/**
 * A read-only view of an existing message, never a second question store.
 * As in CopilotKit's useHumanInTheLoop render/status/respond pattern, controls
 * are active only while awaiting input. The bridge, not the UI, accepts answers.
 * https://docs.copilotkit.ai/reference/v2/hooks/useHumanInTheLoop
 * @typedef {'pending'|'answered'|'dismissed'|'withdrawn'} QuestionStatus
 * @typedef {{kind:'choice', optionId:string}|{kind:'text', text:string}} QuestionAnswer
 */

/** Accepts a message after the existing history reconciliation. */
export function interactiveQuestion(message) {
  const q = message?.question;
  if (message?.role !== 'bot' || typeof message.id !== 'string' || !message.id ||
      !q || typeof q.text !== 'string' || !Array.isArray(q.options) ||
      !q.options.length || q.options.some(option => typeof option !== 'string' || !option.trim())) return null;
  const resolution = message.questionResolution;
  const resolved = ['answered', 'dismissed'].includes(resolution?.state);
  const withdrawn = message.withdrawn || message.repeated || message.duplicate;
  return {
    id: message.id,
    text: q.text,
    options: q.options.map((label, index) => ({
      id: `${message.id}:${index}`, label, recommended: q.recommended === index,
      ...(q.optionLinks?.[index] ? { preview: q.optionLinks[index] } : {}),
    })),
    allowFreeText: true,
    status: resolved ? resolution.state : withdrawn ? 'withdrawn' : 'pending',
    ...(q.link ? { link: q.link } : {}),
    ...(resolved ? { resolution: { ...resolution } } : {}),
    ...(resolution?.state === 'answered' ? { answer: { id: resolution.id, text: resolution.text, source: resolution.source } } : {}),
  };
}

/** Normalize typed input or the existing {answerTo,text} UI's text. No effects. */
export function normalizeInteractiveAnswer(question, answer) {
  if (!question) return { error: 'That question no longer exists.', code: 'unknown-question' };
  if (question.status !== 'pending') return { error: 'That question is already closed. Your answer was not sent.', code: 'question-closed', question };
  let text, option, kind;
  if (typeof answer === 'string') {
    text = answer.trim();
    option = question.options.find(item => item.label === text);
    kind = option ? 'choice' : 'text';
  } else if (answer?.kind === 'choice' && typeof answer.optionId === 'string') {
    option = question.options.find(item => item.id === answer.optionId);
    if (option) { text = option.label; kind = 'choice'; }
  } else if (answer?.kind === 'text' && typeof answer.text === 'string') {
    text = answer.text.trim(); kind = 'text';
  }
  if (!text || !kind) return { error: 'Choose an answer or write your own.', code: 'invalid-answer' };
  return {
    ok: true, answerTo: question.id, text,
    questionAnswer: { kind, ...(option ? { optionId: option.id } : {}) },
  };
}
