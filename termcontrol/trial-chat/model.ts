// Core facts, not another conversation store or state machine.
export type Entry = {
  id: string; ordinal: number; kind: string; state: string; sender: string; recipient?: string;
  relates_to: string | null; run: string; created: string; reason: string;
  payload: { text?: string; name?: string; mime?: string; digest?: string; state?: string;
    step?: number; total?: number; details?: string; [key: string]: unknown };
};
export type View = { conversation: string; revision: number; viewVersion: string; asOf: string;
  stopped: boolean; task: string; entries: Entry[]; nextBefore: number | null;
  projection?: { version: number; viewVersion: string; asOf: string; openItems: Entry[];
    counts: { open: number; requests: number; questions: number; active: number; waiting: number };
    activity: { active: Entry[]; latestReport: Entry | null };
    imported?: { openRequests: { id: string; status: string; text?: string; words?: string; next?: string }[]; questions: { id: string; text: string }[]; terminalQuestions: { id: string; text: string }[] } | null } };
export const readingKinds = new Set(['owner-message', 'bot-answer', 'question', 'legacy-unknown']);
export const detailKinds = new Set(['agent-hand-off', 'progress', 'helper-result']);
export function receipt(entry: Entry, entries: Entry[]) {
  // Working, closed and process exit are never interpreted as read receipts.
  const received = entry.state === 'received' || entries.some(e => e.relates_to === entry.id &&
    e.kind === 'delivery-event' && e.payload.state === 'received');
  const sent = entry.kind === 'attachment' || entry.kind === 'owner-message' ||
    ['delivered', 'received'].includes(entry.state) || entries.some(e => e.relates_to === entry.id && e.payload.result === 'delivered');
  return received ? 'received' : sent ? 'sent' : 'unknown';
}
export function mergeEntries(previous: Entry[], incoming: Entry[]) {
  const byId = new Map(previous.map(e => [e.id, e]));
  for (const entry of incoming) {
    const old = byId.get(entry.id);
    byId.set(entry.id, old && JSON.stringify(old) === JSON.stringify(entry) ? old : entry);
  }
  return [...byId.values()].sort((a, b) => a.ordinal - b.ordinal);
}
