// Q.51 (Noam 17 Dec 2026): a card the bridge words for the phone carries its Hebrew beside the English (ask.he:
// title, detail, labels by option key). The chat's one language switch picks which is drawn; the keys, the id and the
// answer path never change, so a tap is checked against the live screen exactly as before.
/** Q.51: the one quiet line under a message of his that the agent has not read yet, in the chat's language. */
export function sentLine(entry, he = true) {
  return entry?.delivered ? (he ? 'נשלח' : 'Sent') : (he ? 'שולח…' : 'Sending…');
}

export function localAsk(ask, he = true) {
  if (!ask || !he || !ask.he) return ask;
  const words = ask.he;
  return {
    ...ask,
    title: words.title || ask.title,
    detail: words.detail ?? ask.detail,
    options: (ask.options || []).map((option) => ({ ...option, label: words.labels?.[option.key] || option.label })),
  };
}
