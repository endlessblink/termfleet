import type { CanvasNode, Tab } from "../lib/types";

export const MAX_RECENTLY_CLOSED_ITEMS = 10;

export type RecentlyClosedTerminal = {
  kind: "terminal";
  tab: Tab;
  nodes: CanvasNode[];
  activeTabId: string | null;
  activeTerminalId: string | null;
  selectedNodeId: string | null;
  selectedNodeIds: string[];
};

export interface RecoveryTransfer {
  sourceTabId: string;
  targetTabId: string;
  sourceTerminalId: string;
  replacementTerminalId: string;
  sourcePaneId: string;
  targetPaneId: string;
  provider: "codex" | "claude";
  providerSessionId: string;
}

export function pushRecentlyClosed(
  items: RecentlyClosedTerminal[],
  item: RecentlyClosedTerminal,
): RecentlyClosedTerminal[] {
  return [
    item,
    ...items.filter((candidate) => candidate.tab.id !== item.tab.id),
  ].slice(0, MAX_RECENTLY_CLOSED_ITEMS);
}

export function applyRecoveryTransfers(
  tabs: Tab[],
  transfers: RecoveryTransfer[],
): Tab[] {
  let nextTabs = tabs;
  for (const transfer of transfers) {
    const sourceIndex = nextTabs.findIndex(
      (tab) => tab.id === transfer.sourceTabId,
    );
    const targetIndex = nextTabs.findIndex(
      (tab) => tab.id === transfer.targetTabId,
    );
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex)
      continue;
    const source = nextTabs[sourceIndex];
    const target = nextTabs[targetIndex];
    const sourceTemplate =
      source.terminals.find(
        (terminal) => terminal.id !== transfer.sourceTerminalId,
      ) ?? source.terminals[0];
    const targetTemplate =
      target.terminals.find(
        (terminal) => terminal.id !== transfer.sourceTerminalId,
      ) ?? target.terminals[0];
    if (!sourceTemplate || !targetTemplate) continue;
    const moved = {
      ...targetTemplate,
      id: transfer.sourceTerminalId,
      paneId: transfer.sourcePaneId,
      status: "starting" as const,
      reused: true,
      recoveryLifecycle: "alive" as const,
      agentProvider: transfer.provider,
      providerSessionId: transfer.providerSessionId,
      lastError: undefined,
    };
    const replacement = {
      ...sourceTemplate,
      id: transfer.replacementTerminalId,
      paneId: transfer.targetPaneId,
      status: "starting" as const,
      reused: false,
      recoveryLifecycle: "alive" as const,
      agentProvider: "shell" as const,
      providerSessionId: undefined,
      lastError: undefined,
    };
    nextTabs = nextTabs.map((tab, index) => {
      if (index === sourceIndex)
        return {
          ...tab,
          terminals: [replacement],
          activePaneId: transfer.targetPaneId,
          splitLayout: { ...tab.splitLayout, id: transfer.targetPaneId },
        };
      if (index === targetIndex)
        return {
          ...tab,
          terminals: [moved],
          activePaneId: transfer.sourcePaneId,
          splitLayout: { ...tab.splitLayout, id: transfer.sourcePaneId },
        };
      return tab;
    });
  }
  return nextTabs;
}
