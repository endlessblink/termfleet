import { useEffect, useState } from "react";
import {
  ClipboardCopy,
  NotebookText,
  PenLine,
  TerminalSquare,
} from "lucide-react";
import {
  agentReconnectCommand,
  type AgentRecoveryTarget,
} from "../lib/agentReconnect";
import { BOARD_DEFAULT_SIZE } from "../lib/boardStore";
import { priorityPaneId } from "../lib/cpuPriority";
import type { CanvasNode, Tab } from "../lib/types";
import { useWorkspaceStore } from "../stores/workspace";
import { TERMINAL_LABEL_COLORS } from "./magicCanvasHelpers";
import { UrgentMenuItem } from "./UrgentMenuItem";

export interface MagicCanvasContextMenuProps {
  menu: { x: number; y: number; canvasX: number; canvasY: number } | null;
  setMenu: (next: { x: number; y: number; canvasX: number; canvasY: number } | null) => void;
  createTerminalAt: (canvasX: number, canvasY: number) => void;
  addCanvasNode: (node: Omit<CanvasNode, "id">) => unknown;
  labelMenu: { nodeId: string; x: number; y: number } | null;
  setLabelMenu: (next: { nodeId: string; x: number; y: number } | null) => void;
  labelMenuTab?: Tab;
  resolvedLabelMenuReconnectProvider: string | null;
  resolvedLabelMenuReconnectTarget: AgentRecoveryTarget | null;
  labelMenuRecoveryLoading: boolean;
  updateCanvasNode: (id: string, patch: Partial<CanvasNode>) => void;
}

export function MagicCanvasContextMenu({
  menu,
  setMenu,
  createTerminalAt,
  addCanvasNode,
  labelMenu,
  setLabelMenu,
  labelMenuTab,
  resolvedLabelMenuReconnectProvider,
  resolvedLabelMenuReconnectTarget,
  labelMenuRecoveryLoading,
  updateCanvasNode,
}: MagicCanvasContextMenuProps) {
  const labelNode = labelMenu
    ? useWorkspaceStore
        .getState()
        .canvasState.nodes.find((candidate) => candidate.id === labelMenu.nodeId)
    : undefined;
  const [renameDraft, setRenameDraft] = useState("");
  useEffect(() => {
    if (!labelMenu) return;
    setRenameDraft(
      labelNode?.topicLabel ?? labelMenuTab?.topicLabel ?? labelNode?.title ?? labelMenuTab?.title ?? "",
    );
  }, [labelMenu?.nodeId]);
  const commitLabelRename = () => {
    if (!labelMenu) return;
    const trimmed = renameDraft.trim();
    if (trimmed) useWorkspaceStore.getState().renameCanvasNode(labelMenu.nodeId, trimmed);
  };

  return (
    <>
      {menu && (
        <>
          <div
            style={{ position: "fixed", inset: 0, zIndex: 50 }}
            onMouseDown={() => setMenu(null)}
            onContextMenu={(event) => {
              event.preventDefault();
              setMenu(null);
            }}
          />
          <div
            role="menu"
            style={{
              position: "fixed",
              left: Math.min(menu.x, window.innerWidth - 196),
              top: Math.min(menu.y, window.innerHeight - 120),
              zIndex: 51,
              minWidth: 184,
              padding: 5,
              background: "var(--surface-raised)",
              borderRadius: "var(--radius-md)",
              boxShadow: "var(--elev-menu)",
              border: "1px solid var(--border-strong)",
            }}
          >
            {[
              {
                icon: <TerminalSquare size={14} strokeWidth={1.8} />,
                label: "New terminal here",
                run: () => createTerminalAt(menu.canvasX, menu.canvasY),
              },
              {
                icon: <NotebookText size={14} strokeWidth={1.8} />,
                label: "New note here",
                run: () =>
                  addCanvasNode({
                    type: "note",
                    title: "Run note",
                    x: Math.round(menu.canvasX),
                    y: Math.round(menu.canvasY),
                    width: 280,
                    height: 160,
                    content:
                      "Capture the command, blocker, or next action for this run.",
                  }),
              },
              {
                icon: <PenLine size={14} strokeWidth={1.8} />,
                label: "New drawing board here",
                run: () =>
                  addCanvasNode({
                    type: "board",
                    title: "Drawing board",
                    x: Math.round(menu.canvasX),
                    y: Math.round(menu.canvasY),
                    width: BOARD_DEFAULT_SIZE.width,
                    height: BOARD_DEFAULT_SIZE.height,
                  }),
              },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className="workspace-launch-config-item"
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: 9,
                  padding: "9px 10px",
                  border: "none",
                  borderRadius: "var(--radius-md)",
                  background: "transparent",
                  color: "var(--text-primary)",
                  fontFamily: "var(--font-ui)",
                  fontSize: 13,
                  cursor: "pointer",
                  textAlign: "left",
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  item.run();
                  setMenu(null);
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {labelMenu && (
        <>
          <div
            style={{ position: "fixed", inset: 0, zIndex: 50 }}
            onMouseDown={() => setLabelMenu(null)}
            onContextMenu={(event) => {
              event.preventDefault();
              setLabelMenu(null);
            }}
          />
          <div
            role="menu"
            aria-label="Terminal label color"
            style={{
              position: "fixed",
              left: Math.min(labelMenu.x, window.innerWidth - 220),
              top: Math.min(labelMenu.y, window.innerHeight - 280),
              zIndex: 51,
              minWidth: 196,
              padding: 6,
              background: "var(--surface-raised)",
              borderRadius: "var(--radius-md)",
              boxShadow: "var(--elev-menu)",
              border: "1px solid var(--border-strong)",
            }}
          >
            <div style={{ padding: "4px 6px 8px", borderBottom: "1px solid var(--border-subtle)", marginBottom: 4 }}>
              <div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-tertiary)", marginBottom: 4 }}>
                Rename
              </div>
              <input
                type="text"
                aria-label="Rename terminal"
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onBlur={commitLabelRename}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitLabelRename();
                    setLabelMenu(null);
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setLabelMenu(null);
                  }
                }}
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "5px 8px",
                  borderRadius: 6,
                  border: "1px solid var(--border-strong)",
                  background: "var(--surface-base)",
                  color: "var(--text-primary)",
                  fontSize: 12.5,
                  outline: "none",
                }}
              />
            </div>
            <UrgentMenuItem
              paneId={priorityPaneId(
                labelMenuTab?.id,
                labelMenuTab?.activePaneId ?? labelMenuTab?.terminals[0]?.paneId,
              )}
              onDone={() => setLabelMenu(null)}
            />
            {resolvedLabelMenuReconnectProvider && (
              <>
                <div
                  style={{
                    padding: "7px 9px 4px",
                    color: "var(--text-tertiary)",
                    fontFamily: "var(--font-ui)",
                    fontSize: 11,
                    fontWeight: 500,
                    letterSpacing: "var(--label-caps-tracking)",
                    textTransform: "uppercase",
                  }}
                >
                  Reconnect this chat
                </div>
                <button
                  type="button"
                  role="menuitem"
                  className="workspace-launch-config-item"
                  aria-label={
                    resolvedLabelMenuReconnectTarget
                      ? `Copy exact ${resolvedLabelMenuReconnectProvider} reconnect command`
                      : "Conversation ID not captured"
                  }
                  disabled={!resolvedLabelMenuReconnectTarget || labelMenuRecoveryLoading}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    gap: 9,
                    padding: "9px",
                    border: "none",
                    borderRadius: "var(--radius-md)",
                    background: resolvedLabelMenuReconnectTarget
                      ? "color-mix(in srgb, var(--accent-info) 12%, transparent)"
                      : "transparent",
                    color: resolvedLabelMenuReconnectTarget
                      ? "var(--text-primary)"
                      : "var(--text-tertiary)",
                    fontFamily: "var(--font-ui)",
                    fontSize: 13,
                    cursor: resolvedLabelMenuReconnectTarget ? "pointer" : "default",
                    textAlign: "left",
                    opacity: resolvedLabelMenuReconnectTarget ? 1 : 0.72,
                  }}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    if (!resolvedLabelMenuReconnectTarget || labelMenuRecoveryLoading) return;
                    void navigator.clipboard?.writeText(
                      agentReconnectCommand(resolvedLabelMenuReconnectTarget),
                    );
                    setLabelMenu(null);
                  }}
                >
                  <ClipboardCopy size={15} strokeWidth={1.8} />
                  <span style={{ display: "grid", gap: 2 }}>
                    <span>
                      {labelMenuRecoveryLoading
                        ? "Finding this chat…"
                        : resolvedLabelMenuReconnectTarget
                          ? `Copy exact ${resolvedLabelMenuReconnectProvider} command`
                          : "Conversation ID not captured"}
                    </span>
                    <span
                      style={{
                        color: "var(--text-tertiary)",
                        fontSize: 11,
                      }}
                    >
                      {labelMenuRecoveryLoading
                        ? "Reading the pane's saved chat identity"
                        : resolvedLabelMenuReconnectTarget
                          ? "Paste it into a terminal to reopen this chat"
                          : "This chat cannot produce an exact command yet"}
                    </span>
                  </span>
                </button>
                <div
                  style={{
                    borderTop: "1px solid var(--border-subtle)",
                    margin: "4px 4px 2px",
                  }}
                />
              </>
            )}
            {TERMINAL_LABEL_COLORS.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className="workspace-launch-config-item"
                aria-label={`Set terminal label color ${item.label}`}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: 9,
                  padding: "8px 9px",
                  border: "none",
                  borderRadius: "var(--radius-md)",
                  background: "transparent",
                  color: "var(--text-primary)",
                  fontFamily: "var(--font-ui)",
                  fontSize: 13,
                  cursor: "pointer",
                  textAlign: "left",
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  const linkedTabId = useWorkspaceStore
                    .getState()
                    .canvasState.nodes.find(
                      (candidate) => candidate.id === labelMenu.nodeId,
                    )?.terminalTabId;
                  if (linkedTabId) {
                    useWorkspaceStore.getState().updateTab(linkedTabId, {
                      color: item.value,
                    });
                  }
                  updateCanvasNode(labelMenu.nodeId, {
                    labelColor: item.value,
                  });
                  setLabelMenu(null);
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 13,
                    height: 13,
                    borderRadius: 4,
                    background: item.value ?? "var(--surface-rail)",
                    boxShadow: item.value
                      ? "inset 0 0 0 1px color-mix(in srgb, #ffffff 20%, transparent)"
                      : "inset 0 0 0 1px var(--border-subtle)",
                  }}
                />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
