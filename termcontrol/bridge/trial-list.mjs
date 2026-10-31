/**
 * D90: once the new chat base runs a bot, that bot stays in the ordinary bot list (even though the old store has
 * archived it) and opens the new chat screen. Pure so the list can be checked privately before any live move.
 */
export function withNewBaseBot(listed, state, archived, botId) {
  if (state?.mode !== 'on') return listed;
  const id = state.bot || botId;
  const out = [...listed];
  const i = out.findIndex((b) => b.id === id);
  if (i >= 0) { out[i] = { ...out[i], trial: true }; return out; }
  const moved = (archived || []).find((b) => b.id === id);
  if (moved) out.push({ ...moved, trial: true, state: 'idle', job: '', rules: '', messages: 0, unread: 0, waitingOn: 0, helpers: [], lastAt: 0 });
  return out;
}
