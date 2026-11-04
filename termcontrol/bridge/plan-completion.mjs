/** No registered completion producer yet. JSON claims are not capabilities. */
export function completionDecision(authority) {
  if (!authority) return { done: false, state: 'Review', gap: 'Authority migration required; historical claim only.' };
  if (authority.policy_revision !== null || authority.completion_json !== null) return { done: false, state: 'Verifying', gap: 'No registered verifier supports this policy/candidate and its required evidence classes yet.' };
  return { done: false, state: authority.legacy_checked ? 'Review' : ({ working: 'Working', verifying: 'Verifying' }[authority.lifecycle] || 'Planned'), gap: 'No registered task policy/verifier; installed, real-use and owner evidence are not waived.' };
}
