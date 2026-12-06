// This classifies a waiting alert only, never a permission to start a turn.
export function hasWaitingOwner(words, entries, readChat) {
  // Preserve the established fallback for ordinary free text and internal nudges.
  if (words.some(text => !/^\[(?:Event, not from Noam\b|[^\]]{3,60}\])/.test(String(text)))) return true;
  const refs = new Set(entries.map(entry => entry.of).filter(id => typeof id === 'string' && id));
  if (!refs.size) return false;
  // An explicit answer has a bracketed question prefix just like a system nudge.
  // Recognize it only if a current waiting entry points to exactly one saved owner row.
  try {
    const exact = new Map();
    for (const row of readChat()) if (refs.has(row.id)) {
      if (exact.has(row.id)) exact.set(row.id,null);
      else exact.set(row.id,row);
    }
    return [...exact.values()].some(row => row?.role === 'operator' && row.origin === 'owner'
      && row.ordinaryAnswerNeedsQueue === true && typeof row.answerTo === 'string' && row.answerTo.length > 0);
  } catch {
    return false;
  }
}
