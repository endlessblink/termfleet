// TF-230: what a map card honestly is, read from one stored outcome (written by whoever ended the terminal, through the one kill
// door) instead of guessed from the lifecycle kind. A terminal that ended before outcomes were stored is "stopped" with nothing
// recorded, never "unknown". Pure: the saved-terminal list, the live ids and the app's own close records in, one state out.

export type StoredOutcome = { kind: string; by?: string | null; at?: number | null; reason?: string | null };
export type OutcomeSession = { id: string; providerSessionId?: string | null; outcome?: StoredOutcome | null };
export type TerminalOutcome = {
  kind: "live" | "starting" | "refused" | "asleep" | "closed" | "stopped" | "removed" | "nothing" | "unstarted";
  by: string | null;
  at: number | null;
  conversation: boolean;
  reason?: string;
};

export function terminalOutcome(
  id: string,
  ctx: {
    sessions: OutcomeSession[];
    liveIds: Set<string>;
    closedSessionIds: Set<string>;
    unstarted?: boolean;
    starting?: Set<string>;
    refused?: Map<string, string>;
  },
): TerminalOutcome {
  const none = { by: null, at: null, conversation: false };
  if (ctx.liveIds.has(id)) return { kind: "live", ...none };
  if (ctx.closedSessionIds.has(id)) return { kind: "removed", ...none };
  if (ctx.starting?.has(id)) return { kind: "starting", ...none };
  const refused = ctx.refused?.get(id);
  if (refused) return { kind: "refused", ...none, reason: refused };
  const saved = ctx.sessions.find((session) => session.id === id);
  if (!saved) return { kind: ctx.unstarted ? "unstarted" : "nothing", ...none };
  const conversation = Boolean(saved.providerSessionId);
  const stored = saved.outcome;
  if (stored && (stored.kind === "asleep" || stored.kind === "closed")) {
    return { kind: stored.kind, by: stored.by ?? null, at: stored.at ?? null, conversation };
  }
  return { kind: "stopped", ...none, conversation };
}
