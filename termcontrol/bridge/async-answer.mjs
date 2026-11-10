// The words that answer a question the agent asked without stopping (Codex request_user_input_async): the tapped choice's own
// text, or his typed answer. Pure. Null when the choice is not one of the question's choices.
export function asyncAnswerText(ask, payload = {}) {
  if (typeof payload.answer === 'string') return payload.answer.trim().slice(0, 4000) || null;
  const picked = (ask?.options || []).find((option) => option.key === String(payload.choice));
  return picked?.label ? String(picked.label) : null;
}
