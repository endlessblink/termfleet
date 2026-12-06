// clientUserMessageId is correlation, not permission to repeat turn/start.
export async function recoverDispatchedTurn(engine, clientId) {
  if (typeof clientId !== 'string' || !clientId) return null;
  const cursors = new Set(), matches = new Map(), deadline = Date.now() + 10_000;
  let cursor;
  for (let pageNumber = 0; pageNumber < 100 && Date.now() < deadline; pageNumber++) {
    const page = await engine.request('thread/turns/list', {
      threadId: engine.threadId, limit: 50, sortDirection: 'desc', itemsView: 'full', ...(cursor ? { cursor } : {}),
    }, Math.min(5000, Math.max(1, deadline - Date.now())));
    if (!Array.isArray(page?.data)) return null;
    for (const turn of page.data) {
      if (!Array.isArray(turn?.items) || !turn.items.some(item => item?.type === 'userMessage' && item.clientId === clientId)) continue;
      if (!turn.id || (turn.itemsView && turn.itemsView !== 'full') || !['inProgress', 'completed', 'failed', 'interrupted'].includes(turn.status)) return null;
      matches.set(turn.id, turn);
    }
    if (matches.size > 1) return null;
    if (page.nextCursor == null) return matches.values().next().value || null;
    if (typeof page.nextCursor !== 'string' || !page.nextCursor || cursors.has(page.nextCursor)) return null;
    cursor = page.nextCursor; cursors.add(cursor);
  }
  return null; // Incomplete history is uncertainty, never permission to repeat work.
}

// A failed/interrupted turn may have saved partial text. Only a successful
// turn implicitly certifies every historical item as complete.
export function completedTurnItems(turn) {
  const status=turn?.status;
  if (!['completed','inProgress','failed','interrupted'].includes(status)) return [];
  return (Array.isArray(turn.items) ? turn.items : []).filter(item => {
    if (!item || typeof item.type !== 'string' || typeof item.id !== 'string' || item.type === 'userMessage') return false;
    if (status === 'completed') return true;
    const stamped=item.status == null && Number.isFinite(item.completedAtMs) && item.completedAtMs > 0;
    if (item.type === 'agentMessage') return item.status === 'completed' || stamped;
    return ['completed','failed','declined'].includes(item.status) || stamped;
  });
}
