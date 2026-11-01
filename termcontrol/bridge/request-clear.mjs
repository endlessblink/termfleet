// Noam's own "clear" of requests from the right panel (1 Nov: "I need to be able to clear those too or ask the bot to load and process them").
// A clear is his genuine word recorded as a status change by him; undo puts the request back as new. Pure: ids in, ledger events out.
export const MAX_IDS = 500;
const ID = /^R-\d+$/;

export function validIds(ids) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter((id) => ID.test(id));
  return list.length && list.length <= MAX_IDS ? list : null;
}

/** Ledger events for clearing (status dropped) or undoing a clear (status new again), all by Noam with the same owner message. */
export function clearEvents(ids, { ownerMsg, undo = false }) {
  return ids.map((id) => undo
    ? { e: 'status', id, status: 'new', note: 'Noam undid the clear from the panel', by: 'noam', ownerMsg }
    : { e: 'status', id, status: 'dropped', note: 'Noam cleared it from the panel', by: 'noam', ownerMsg });
}
