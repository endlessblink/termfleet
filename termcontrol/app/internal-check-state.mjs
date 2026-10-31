// Presentation classification only; never grants authority or resolves a question.
export function isInternalCheckError(message) {
  return message?.role === 'error' && !message.question && !message.checklist
    && (message.text === 'Coordination stopped before execution: this conversation is not ready.'
      || (Array.isArray(message.coordinationFailure?.guardCodes)
        && message.coordinationFailure.guardCodes.length > 0
        && message.coordinationFailure.guardCodes.every(code => typeof code === 'string')));
}
