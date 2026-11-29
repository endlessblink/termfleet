import type { AgentReconnectResult } from "./agentReconnect";

export type DeadMapCardOutcome =
  | "live"
  | "closed"
  | "asleep-resumable"
  | "ended-no-conversation";

export interface PersistedMapSessionLike {
  id: string;
  lifecycle?: "unknown" | "recoverable" | "intentional-kill" | "backup-only";
  provenance?: "explicit-user-close" | "legacy-unverified" | "sidecar-only";
  backupOnly?: boolean;
  provider?: string;
  providerSessionId?: string;
}

export interface MapConnectOutcomePresentation {
  notice: string;
  auditKind: string;
  auditReason: string;
}

export function hasResumableConversation(
  session: Pick<PersistedMapSessionLike, "providerSessionId">,
): boolean {
  return typeof session.providerSessionId === "string" && session.providerSessionId.trim().length > 0;
}

/**
 * Classify a persisted terminal session into one honest map-card outcome
 * (TF-230, D23, D111):
 * - live: currently running in the daemon
 * - closed: explicitly closed, or ended intentionally from outside with no
 *   resumable conversation (leaves the map instead of lingering as "unknown")
 * - asleep-resumable: not live, but has a saved provider conversation that can
 *   be resumed
 * - ended-no-conversation: not live and holds no resumable conversation
 */
export function classifyPersistedMapSession(
  session: PersistedMapSessionLike,
  options: { isLive: boolean; isExplicitlyClosed: boolean },
): DeadMapCardOutcome {
  if (options.isLive) return "live";
  if (options.isExplicitlyClosed) return "closed";
  // Noam 29 Nov 23:32: helpers intentionally closed by their starter agent must
  // leave the map automatically (Claude/Codex keep their conversation history).
  if (session.lifecycle === "intentional-kill") {
    return "closed";
  }
  if (hasResumableConversation(session)) {
    return "asleep-resumable";
  }
  return "ended-no-conversation";
}

/**
 * Reconcile persisted sessions loaded during workspace hydration.
 *
 * Previously, any `intentional-kill` session missing from `closedSessionIds`
 * was downgraded to `lifecycle: "unknown" / provenance: "legacy-unverified"`
 * and kept on the map forever. Now:
 * - Live sessions are never touched.
 * - `intentional-kill` sessions with NO resumable conversation are treated as
 *   closed from outside so their dead cards leave the map.
 * - `intentional-kill` sessions WITH a resumable conversation stay resumable
 *   so no saved chat is lost.
 */
export function reconcileHydratedPersistedSessions<T extends PersistedMapSessionLike>(
  loadedSessions: T[],
  closedSessionIds: Set<string>,
  liveSessionIds: Set<string>,
): { sessions: T[]; externallyClosedIds: string[] } {
  const externallyClosedIds: string[] = [];
  const sessions = loadedSessions.map((session) => {
    const outcome = classifyPersistedMapSession(session, {
      isLive: liveSessionIds.has(session.id),
      isExplicitlyClosed: closedSessionIds.has(session.id),
    });
    if (
      outcome === "closed" &&
      !closedSessionIds.has(session.id) &&
      session.lifecycle === "intentional-kill"
    ) {
      externallyClosedIds.push(session.id);
      return session;
    }
    if (
      outcome === "asleep-resumable" &&
      session.lifecycle === "intentional-kill" &&
      !closedSessionIds.has(session.id)
    ) {
      return {
        ...session,
        lifecycle: "recoverable" as const,
        provenance: "legacy-unverified" as const,
        backupOnly: false,
      };
    }
    return session;
  });
  return { sessions, externallyClosedIds };
}

/**
 * Produce an always-honest, never-silent notice and audit reason for a map
 * card's Connect/Open click (TF-230).
 */
export function describeMapConnectOutcome(
  result: AgentReconnectResult,
  options: { isLive: boolean },
): MapConnectOutcomePresentation {
  if (result.ownedElsewhere.length) {
    return {
      notice:
        "That chat is still open in another terminal — go to it there, or free it first.",
      auditKind: "owned-elsewhere",
      auditReason: "saved conversation is owned by another live terminal",
    };
  }
  if (result.pendingColdRestore.length) {
    return {
      notice:
        "That chat is asleep — it resumes on the next relaunch, or you can remove this card.",
      auditKind: "pending-cold-restore",
      auditReason: "saved conversation is dormant and awaiting cold restore",
    };
  }
  if (result.failed.length) {
    return {
      notice: `Could not reconnect the saved chat: ${result.failed[0].reason}`,
      auditKind: "failed",
      auditReason: result.failed[0].reason,
    };
  }
  if (result.missingSession.length) {
    return {
      notice:
        "The saved conversation is no longer on this machine — you can remove this card.",
      auditKind: "missing-session",
      auditReason: "saved conversation transcript is missing locally",
    };
  }
  if (result.missingRecovery.length) {
    if (options.isLive) {
      return {
        notice: "No saved chat for this terminal — connected to the live shell instead.",
        auditKind: "missing-recovery-live-shell",
        auditReason: "no saved conversation; attached to live shell",
      };
    }
    return {
      notice:
        "This terminal ended with no saved chat to resume — remove this card or open a new terminal.",
      auditKind: "ended-no-conversation",
      auditReason: "terminal is not live and has no saved conversation",
    };
  }
  if (result.alreadyRunning.length) {
    return {
      notice: "Connected — the agent is already running here.",
      auditKind: "already-running",
      auditReason: "agent is already running in this terminal",
    };
  }
  if (result.resumed.length) {
    return {
      notice: "Reconnecting the saved chat…",
      auditKind: "resumed",
      auditReason: "resumed saved conversation",
    };
  }
  if (options.isLive) {
    return {
      notice: "Connected to the live terminal.",
      auditKind: "attached-live",
      auditReason: "attached to live terminal",
    };
  }
  return {
    notice:
      "This terminal is no longer running and has nothing to resume — remove this card or open a new terminal.",
    auditKind: "not-running-no-target",
    auditReason: "connect clicked on a dead terminal with no resumable target",
  };
}
