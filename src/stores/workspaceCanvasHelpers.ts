import type { CanvasNode, CanvasState, Tab } from "../lib/types";
import { terminalNodePosition } from "./workspacePureHelpers.ts";

export const TERMINAL_MAP_NODE_SIZE = { width: 1180, height: 720 };
const AUTO_READABLE_TERMINAL_SIZES = new Set(["1180x720", "1180x560"]);

export const CANVAS_NODE_MIN_SIZE: Record<
  CanvasNode["type"],
  { width: number; height: number }
> = {
  terminal: TERMINAL_MAP_NODE_SIZE,
  preview: { width: 620, height: 420 },
  file: { width: 260, height: 120 },
  note: { width: 220, height: 120 },
  board: { width: 380, height: 280 },
};

export function normalizedTerminalNodeSize(node: CanvasNode) {
  if (
    !node.userSized &&
    AUTO_READABLE_TERMINAL_SIZES.has(`${node.width}x${node.height}`)
  ) {
    return TERMINAL_MAP_NODE_SIZE;
  }
  return {
    width: Math.max(node.width, TERMINAL_MAP_NODE_SIZE.width),
    height: Math.max(node.height, TERMINAL_MAP_NODE_SIZE.height),
  };
}

export function terminalNodeForTab(tab: Tab, index: number): CanvasNode {
  const position = terminalNodePosition(index);
  return {
    id: `terminal-map-${tab.id}`,
    type: "terminal",
    title: tab.title,
    x: position.x,
    y: position.y,
    width: TERMINAL_MAP_NODE_SIZE.width,
    height: TERMINAL_MAP_NODE_SIZE.height,
    terminalTabId: tab.id,
    linkedTerminalPaneId: tab.activePaneId,
    terminalCwd: tab.initialCwd,
  };
}

export function normalizeCanvasState(
  canvasState: CanvasState | undefined,
  tabs: Tab[],
  defaultCanvasState: CanvasState,
  defaultPreviewUrl: string,
): CanvasState {
  const source = canvasState ?? defaultCanvasState;
  const tabIds = new Set(tabs.map((tab) => tab.id));
  const liveTerminalIds = new Set(
    tabs.flatMap((tab) => tab.terminals.map((terminal) => terminal.id)),
  );
  const seenNodeIds = new Set<string>();
  const seenTerminalTabIds = new Set<string>();
  const normalizedNodes: CanvasNode[] = [];

  for (const node of source.nodes) {
    if (seenNodeIds.has(node.id)) continue;
    if (node.id.startsWith("terminal-node-")) continue;
    if ((node.type === "terminal" || node.type === "preview") && node.terminalTabId) {
      if (!tabIds.has(node.terminalTabId)) continue;
      if (node.type === "terminal") {
        if (seenTerminalTabIds.has(node.terminalTabId)) continue;
        seenTerminalTabIds.add(node.terminalTabId);
      }
    }

    const min = CANVAS_NODE_MIN_SIZE[node.type];
    if (node.type === "terminal") {
      const size = normalizedTerminalNodeSize(node);
      const linkedTab = node.terminalTabId
        ? tabs.find((tab) => tab.id === node.terminalTabId)
        : undefined;
      const linkedTerminal =
        linkedTab?.terminals.find((terminal) => terminal.id === node.terminalPtyId) ??
        linkedTab?.terminals.find(
          (terminal) => terminal.paneId === node.linkedTerminalPaneId,
        ) ??
        linkedTab?.terminals.find((terminal) => terminal.paneId === linkedTab.activePaneId);
      normalizedNodes.push({
        ...node,
        // An explicit map-to-pane link is recovery identity, not a view
        // preference. Preserve it even when another split pane was active at
        // shutdown; only fall back to the active pane when the saved link no
        // longer names a terminal owned by this tab.
        linkedTerminalPaneId: linkedTerminal?.paneId ?? node.linkedTerminalPaneId,
        terminalPtyId:
          linkedTerminal?.id ??
          (node.terminalPtyId && liveTerminalIds.has(node.terminalPtyId)
            ? node.terminalPtyId
            : undefined),
        ...size,
      });
    } else if (node.type === "preview") {
      normalizedNodes.push({
        ...node,
        width: Math.max(node.width, min.width),
        height: Math.max(node.height, min.height),
        previewUrl: node.previewUrl ?? defaultPreviewUrl,
      });
    } else {
      normalizedNodes.push({
        ...node,
        width: Math.max(node.width, min.width),
        height: Math.max(node.height, min.height),
      });
    }

    seenNodeIds.add(node.id);
  }

  const missingTerminalNodes = tabs
    .filter((tab) => !seenTerminalTabIds.has(tab.id))
    .map((tab, index) => terminalNodeForTab(tab, seenTerminalTabIds.size + index));
  const nodes = [...normalizedNodes, ...missingTerminalNodes];
  const selectedNodeId = nodes.some((node) => node.id === source.selectedNodeId)
    ? source.selectedNodeId
    : nodes[0]?.id ?? null;
  const selectedNodeIds = (
    source.selectedNodeIds ?? [selectedNodeId].filter(Boolean)
  ).filter((id): id is string => nodes.some((node) => node.id === id));

  return {
    ...defaultCanvasState,
    ...source,
    nodes,
    selectedNodeId,
    selectedNodeIds:
      selectedNodeIds.length > 0
        ? selectedNodeIds
        : selectedNodeId
          ? [selectedNodeId]
          : [],
    viewport: {
      ...defaultCanvasState.viewport,
      ...source.viewport,
    },
  };
}
