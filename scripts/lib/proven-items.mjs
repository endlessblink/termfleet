// Archive an item once it is proven, bring it back if the proof later fails (Noam 3 Nov: "archive them and bring them back if things fail").
// Nothing is deleted: the entry stays in carried.json with archived:true, the proof link and the time.
export function archiveItem(carried, id, proof, now = new Date().toISOString()) {
  if (!proof || !/^(https?:\/\/|\/)/.test(proof)) throw new Error('Archiving needs a proof link (a file path or http link).');
  const item = carried.find((c) => c.id === id && !c.archived);
  if (!item) throw new Error(`No open carried item ${id}.`);
  Object.assign(item, { archived: true, archivedAt: now, proof, state: 'Done' });
  return item;
}
/** failing: ids whose real-use signal is NOT CLEAN or whose scenario failed. Returns the items brought back. */
export function reopenFailing(carried, failing, now = new Date().toISOString()) {
  const back = [];
  for (const c of carried) {
    if (!c.archived || !failing.has(c.id)) continue;
    Object.assign(c, { archived: false, state: 'Review', reopenedAt: now, reopenedBecause: 'proof failed again' });
    back.push(c);
  }
  return back;
}
