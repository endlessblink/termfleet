// TF-230: what a map card honestly is, read from one stored outcome (written by whoever ended the terminal, through the one kill
// door) instead of guessed from the lifecycle kind. A terminal that ended before outcomes were stored is "stopped" with nothing
// recorded, never "unknown". Every card that is not live has a way back (his words 27 Nov: he could not switch dead terminals on):
// resume its own conversation when that conversation still exists, otherwise start a fresh terminal in the same folder. Removing a
// card is never part of the state; it stays a small separate action. Pure.

export type StoredOutcome = { kind: string; by?: string | null; at?: number | null; reason?: string | null };
export type OutcomeSession = { id: string; providerSessionId?: string | null; outcome?: StoredOutcome | null };
export type WayBack = "none" | "resume" | "fresh" | "start";
export type TerminalOutcome = {
  kind: "live" | "starting" | "refused" | "asleep" | "closed" | "stopped" | "removed" | "nothing" | "unstarted";
  by: string | null;
  at: number | null;
  conversation: boolean;
  wayBack: WayBack;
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
    /** The pane's own conversation id (from the terminal record or its status sidecar), mapped to whether the provider still
     *  keeps that conversation on this machine. Read from here first; the saved-terminal meta is the fallback. */
    conversations?: Map<string, boolean>;
    /** Whether the terminal's folder still exists, for a fresh start there. */
    folderExists?: boolean;
  },
): TerminalOutcome {
  const base = { by: null, at: null, conversation: false };
  if (ctx.liveIds.has(id)) return { kind: "live", ...base, wayBack: "none" };
  if (ctx.closedSessionIds.has(id)) return { kind: "removed", ...base, wayBack: "none" };
  const saved = ctx.sessions.find((session) => session.id === id);
  const conversation = ctx.conversations?.get(id) ?? Boolean(saved?.providerSessionId);
  const wayBack: WayBack = conversation ? "resume" : ctx.folderExists === false ? "none" : saved ? "fresh" : "start";
  if (ctx.starting?.has(id)) return { kind: "starting", ...base, conversation, wayBack: "none" };
  const refused = ctx.refused?.get(id);
  if (refused) return { kind: "refused", ...base, conversation, wayBack, reason: refused };
  if (!saved) return { kind: ctx.unstarted ? "unstarted" : "nothing", ...base, conversation, wayBack };
  const stored = saved.outcome;
  if (stored && (stored.kind === "asleep" || stored.kind === "closed")) {
    return { kind: stored.kind, by: stored.by ?? null, at: stored.at ?? null, conversation, wayBack };
  }
  return { kind: "stopped", ...base, conversation, wayBack };
}
