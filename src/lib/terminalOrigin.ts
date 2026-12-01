import type { Tab } from "./types";

export interface TerminalOriginBadge {
  kind: "bot" | "agent";
  badge: string;
  shortBadge: string;
  accentColor: string;
  title: string;
}

/**
 * Classifies whether a tab was opened by a bot, an agent helper/spawn, or the operator.
 * Used on map cards (including zoomed-out badges) and sidebar rows.
 */
export function resolveTerminalOrigin(
  tab: Pick<Tab, "childOf" | "launchRequestId" | "openedBy" | "workstream"> | undefined | null,
): TerminalOriginBadge | null {
  if (!tab) return null;

  const isBot =
    tab.openedBy?.kind === "bot" ||
    Boolean(tab.launchRequestId && /^bot[-_:]/i.test(tab.launchRequestId)) ||
    tab.workstream?.launchMode === "bot";

  if (isBot) {
    const label = tab.openedBy?.label?.trim();
    return {
      kind: "bot",
      badge: label ? `Bot · ${label}` : "Bot",
      shortBadge: label ? `🤖 ${label}` : "🤖 Bot",
      accentColor: "#f59e0b",
      title: label ? `Opened automatically by bot (${label})` : "Opened automatically by a bot",
    };
  }

  const isAgent =
    tab.openedBy?.kind === "agent" ||
    Boolean(tab.childOf) ||
    Boolean(tab.launchRequestId);

  if (isAgent) {
    const label = tab.openedBy?.label?.trim();
    const badge = label
      ? `Agent · ${label}`
      : tab.childOf
        ? "Helper"
        : "Agent-opened";
    const shortBadge = label
      ? `↳ ${label}`
      : tab.childOf
        ? "↳ Helper"
        : "↳ Agent";
    return {
      kind: "agent",
      badge,
      shortBadge,
      accentColor: "#8b5cf6",
      title: tab.childOf
        ? "Opened by the terminal the dashed line leads to"
        : label
          ? `Opened by agent (${label})`
          : "Opened automatically by an agent",
    };
  }

  return null;
}
