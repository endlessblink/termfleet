import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Browser,
  ClipboardText,
  FolderOpen,
  Palette,
  Plus,
  PushPin,
  Robot,
  Smiley,
  SquaresFour,
  TerminalWindow,
  TextT,
  Trash,
  TreeStructure,
} from "@phosphor-icons/react";
import { IDENTITY_COLORS } from "../lib/tokens";
import { pathTail } from "../lib/projectDisplay";
import { formatTerminalInstanceReference } from "../lib/terminalInstanceReference";
import {
  createNewTab,
  createTerminalTab,
  splitActivePane,
  splitActivePreviewPane,
  useWorkspaceStore,
} from "../stores/workspace";
import { EmojiPicker } from "./EmojiPicker";
import type { Tab } from "../lib/types";
import { styles } from "./workbenchSidebarStyles";

const TERMINAL_COLORS = [...IDENTITY_COLORS];
const TERMINAL_EMOJIS = ["💻", "⚙️", "🚀", "🧪", "🛠️", "📦", "🔧", "🧭"];

export function TerminalContextMenu({
  tab,
  x,
  y,
  onClose,
}: {
  tab: Tab;
  x: number;
  y: number;
  onClose: () => void;
}) {
  const updateTab = useWorkspaceStore((state) => state.updateTab);
  const [title, setTitle] = useState(tab.title);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    }

    document.addEventListener("mousedown", onPointerDown, true);
    return () => document.removeEventListener("mousedown", onPointerDown, true);
  }, [onClose]);

  const commitTitle = () => {
    const trimmed = title.trim();
    if (!trimmed) return;
    if (trimmed !== tab.title || trimmed !== tab.topicLabel) {
      updateTab(tab.id, { title: trimmed, topicLabel: trimmed });
      const { canvasState, renameCanvasNode } = useWorkspaceStore.getState();
      const linkedNode = canvasState.nodes.find(
        (candidate) => candidate.type === "terminal" && candidate.terminalTabId === tab.id,
      );
      if (linkedNode) renameCanvasNode(linkedNode.id, trimmed);
    }
  };

  const copyInstanceReference = () => {
    const reference = formatTerminalInstanceReference({
      title: tab.title,
      initialCwd: tab.initialCwd,
      tabId: tab.id,
      paneId: tab.activePaneId,
    });
    const writePromise = navigator.clipboard?.writeText(reference);
    void writePromise?.catch((error) => {
      console.error("Failed to copy terminal instance reference", error);
    });
    onClose();
  };

  return (
    <div
      ref={ref}
      className="workspace-terminal-settings-menu"
      style={{
        ...styles.contextMenu,
        left: Math.min(x, window.innerWidth - 240),
        top: Math.min(y, window.innerHeight - 260),
      }}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div style={styles.contextHeader}>
        <TerminalWindow size={14} weight="duotone" />
        <span style={{ minWidth: 0, display: "grid", gap: 1 }}>
          <span
            style={{
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            Terminal settings
          </span>
          <span
            style={{
              color: "var(--text-secondary)",
              fontSize: 11,
              fontWeight: 400,
            }}
          >
            Rename, color, and session glyph
          </span>
        </span>
      </div>

      <label>
        <div style={styles.contextRow}>
          <TextT size={13} />
          <span>Rename</span>
        </div>
        <input
          className="workspace-terminal-settings-input"
          style={styles.contextInput}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={commitTitle}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              commitTitle();
              onClose();
            }
            if (event.key === "Escape") onClose();
          }}
        />
      </label>

      <button
        type="button"
        className="workspace-terminal-instance-reference"
        style={{
          ...styles.contextRow,
          width: "100%",
          border: 0,
          background: "transparent",
          color: "var(--text-primary)",
          cursor: "pointer",
          textAlign: "start",
        }}
        aria-label="Copy instance reference"
        onClick={copyInstanceReference}
      >
        <ClipboardText size={13} />
        <span>Copy instance reference</span>
      </button>

      <div style={styles.contextRow}>
        <Palette size={13} />
        <span>Color</span>
      </div>
      <div style={styles.colorGrid}>
        {TERMINAL_COLORS.map((color) => (
          <button
            key={color}
            className="workspace-terminal-color-swatch"
            data-selected={tab.color === color ? "true" : "false"}
            style={{
              ...styles.colorSwatch,
              background: color,
              boxShadow:
                tab.color === color
                  ? "inset 0 0 0 2px var(--accent-fill)"
                  : "none",
            }}
            title={color}
            aria-label={`Set terminal color ${color}`}
            onClick={() => updateTab(tab.id, { color })}
          />
        ))}
      </div>

      <div style={styles.contextRow}>
        <Smiley size={13} />
        <span>Emoji</span>
      </div>
      <div style={{ ...styles.emojiGrid, position: "relative" }}>
        {TERMINAL_EMOJIS.map((emoji) => (
          <button
            key={emoji}
            className="workspace-terminal-emoji-button"
            data-selected={tab.emoji === emoji ? "true" : "false"}
            style={{
              ...styles.emojiButton,
              borderColor:
                tab.emoji === emoji
                  ? "var(--border-focus)"
                  : "var(--border-subtle)",
              background:
                tab.emoji === emoji
                  ? "var(--surface-selected)"
                  : "var(--surface-rail)",
              color:
                tab.emoji === emoji
                  ? "var(--accent-live)"
                  : "var(--text-primary)",
            }}
            title={emoji}
            aria-label={`Set terminal emoji ${emoji}`}
            onClick={() => updateTab(tab.id, { emoji })}
          >
            {emoji}
          </button>
        ))}
        {/* Quick emojis stay inline; this opens the full searchable picker. */}
        <button
          type="button"
          className="workspace-terminal-emoji-button"
          aria-label="Open full emoji picker"
          title="More emoji…"
          style={{
            ...styles.emojiButton,
            borderColor: "var(--border-subtle)",
          }}
          onClick={() => setShowEmojiPicker((open) => !open)}
        >
          <Smiley size={14} weight="duotone" />
        </button>
        {showEmojiPicker && (
          <div
            style={{ position: "absolute", top: "100%", left: 0, marginTop: 4 }}
          >
            <EmojiPicker
              selected={tab.emoji}
              onSelect={(picked) => updateTab(tab.id, { emoji: picked })}
              onClose={() => setShowEmojiPicker(false)}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export function ProjectContextMenu({
  id,
  name,
  emoji,
  x,
  y,
  onClose,
}: {
  id: string;
  name: string;
  emoji?: string;
  x: number;
  y: number;
  onClose: () => void;
}) {
  const updateGroup = useWorkspaceStore((state) => state.updateGroup);
  const removeGroup = useWorkspaceStore((state) => state.removeGroup);
  const pinnedProjects = useWorkspaceStore((state) => state.pinnedProjects);
  const pinProject = useWorkspaceStore((state) => state.pinProject);
  const unpinProject = useWorkspaceStore((state) => state.unpinProject);
  const currentGroup = useWorkspaceStore((state) =>
    state.groups.find((group) => group.id === id),
  );
  const [value, setValue] = useState(name);
  const ref = useRef<HTMLDivElement>(null);
  const selectedEmoji = currentGroup?.emoji ?? emoji;
  const projectRoot = currentGroup?.projectRoot;
  const pinned = Boolean(projectRoot && pinnedProjects.includes(projectRoot));

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    }
    document.addEventListener("mousedown", onPointerDown, true);
    return () => document.removeEventListener("mousedown", onPointerDown, true);
  }, [onClose]);

  useEffect(() => {
    const input = ref.current?.querySelector("input");
    input?.focus();
    input?.select();
  }, []);

  const groups = useWorkspaceStore((state) => state.groups);
  const sidebarGroupOrder = useWorkspaceStore((state) => state.workspaceUiState.canvasSidebarGroupOrder);
  const reorderSidebarGroups = useWorkspaceStore((state) => state.reorderSidebarGroups);
  const effectiveOrder = sidebarGroupOrder.length > 0 ? sidebarGroupOrder : groups.map((g) => g.id);
  const groupIdx = effectiveOrder.indexOf(id);
  const canMoveUp = groupIdx > 0;
  const canMoveDown = groupIdx >= 0 && groupIdx < effectiveOrder.length - 1;
  const moveGroup = (dir: -1 | 1) => {
    if (groupIdx < 0) return;
    const targetId = effectiveOrder[groupIdx + dir];
    if (!targetId) return;
    reorderSidebarGroups(id, targetId, dir < 0 ? "before" : "after", effectiveOrder);
    onClose();
  };

  const commit = () => {
    const trimmed = value.trim();
    if (trimmed && trimmed !== name) updateGroup(id, { name: trimmed });
  };

  return (
    <div
      ref={ref}
      className="workspace-terminal-settings-menu"
      style={{
        ...styles.contextMenu,
        left: Math.min(x, window.innerWidth - 252),
        top: Math.min(y, window.innerHeight - 322),
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div style={styles.contextHeader}>
        <span style={styles.projectMenuEmoji} aria-hidden="true">
          {selectedEmoji ?? "💻"}
        </span>
        <span style={{ minWidth: 0, display: "grid", gap: 1 }}>
          <span
            style={{
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            Project
          </span>
          <span
            style={{
              color: "var(--text-secondary)",
              fontSize: 11,
              fontWeight: 400,
            }}
          >
            Rename or set project emoji
          </span>
        </span>
      </div>

      <label>
        <div style={styles.contextRow}>
          <TextT size={13} />
          <span>Rename</span>
        </div>
        <input
          className="workspace-terminal-settings-input"
          style={styles.contextInput}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              commit();
              onClose();
            }
            if (event.key === "Escape") onClose();
          }}
        />
      </label>

      <div style={styles.contextRow}>
        <Smiley size={13} />
        <span>Project emoji</span>
      </div>
      <div data-testid="project-emoji-picker">
        <EmojiPicker
          embedded
          selected={selectedEmoji}
          onSelect={(picked) =>
            updateGroup(id, { emoji: picked, emojiSource: "user" })
          }
        />
      </div>

      {groupIdx >= 0 && (
        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
          <button
            type="button"
            className="workspace-explorer-context-item"
            disabled={!canMoveUp}
            onClick={() => moveGroup(-1)}
            style={{
              flex: 1,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              padding: "6px 8px",
              border: "1px solid var(--border-subtle)",
              borderRadius: "var(--radius-md)",
              background: "transparent",
              color: canMoveUp ? "var(--text-primary)" : "var(--text-tertiary)",
              cursor: canMoveUp ? "pointer" : "default",
              opacity: canMoveUp ? 1 : 0.45,
              fontFamily: "var(--font-ui)",
              fontSize: 12,
            }}
          >
            <ArrowUp size={13} />
            <span>Move up</span>
          </button>
          <button
            type="button"
            className="workspace-explorer-context-item"
            disabled={!canMoveDown}
            onClick={() => moveGroup(1)}
            style={{
              flex: 1,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              padding: "6px 8px",
              border: "1px solid var(--border-subtle)",
              borderRadius: "var(--radius-md)",
              background: "transparent",
              color: canMoveDown ? "var(--text-primary)" : "var(--text-tertiary)",
              cursor: canMoveDown ? "pointer" : "default",
              opacity: canMoveDown ? 1 : 0.45,
              fontFamily: "var(--font-ui)",
              fontSize: 12,
            }}
          >
            <ArrowDown size={13} />
            <span>Move down</span>
          </button>
        </div>
      )}

      {projectRoot && (
        <button
          type="button"
          className="workspace-explorer-context-item"
          style={{
            width: "100%",
            marginTop: 6,
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "8px",
            border: "none",
            borderRadius: "var(--radius-md)",
            background: "transparent",
            color: "var(--text-primary)",
            cursor: "pointer",
            fontFamily: "var(--font-ui)",
            fontSize: 13,
            textAlign: "left",
          }}
          onClick={() => {
            if (pinned) unpinProject(projectRoot);
            else pinProject(projectRoot);
            onClose();
          }}
        >
          <PushPin size={13} weight={pinned ? "fill" : "regular"} />
          <span>{pinned ? "Unpin project" : "Pin project"}</span>
        </button>
      )}

      <button
        type="button"
        className="workspace-explorer-context-item workspace-explorer-context-item--danger"
        style={{
          width: "100%",
          marginTop: 6,
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "8px 8px",
          border: "none",
          borderRadius: "var(--radius-md)",
          background: "transparent",
          color: "var(--accent-danger)",
          cursor: "pointer",
          fontFamily: "var(--font-ui)",
          fontSize: 13,
          textAlign: "left",
        }}
        onClick={() => {
          removeGroup(id);
          onClose();
        }}
      >
        <Trash size={13} />
        <span>Remove project</span>
      </button>
    </div>
  );
}

export function NewTerminalLaunchMenu({
  x,
  y,
  onClose,
  onProjectLauncher,
  onAgentWorkstream,
}: {
  x: number;
  y: number;
  onClose: () => void;
  onProjectLauncher: () => void;
  onAgentWorkstream: () => void;
}) {
  const activeTabId = useWorkspaceStore((state) => state.activeTabId);
  const activeTab = useWorkspaceStore((state) =>
    state.tabs.find((tab) => tab.id === activeTabId),
  );
  const setWorkspaceMode = useWorkspaceStore((state) => state.setWorkspaceMode);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    }

    document.addEventListener("mousedown", onPointerDown, true);
    return () => document.removeEventListener("mousedown", onPointerDown, true);
  }, [onClose]);

  useEffect(() => {
    ref.current
      ?.querySelector<HTMLButtonElement>(".workspace-launch-config-item")
      ?.focus();
  }, []);

  function MenuItem({
    label,
    detail,
    icon,
    onClick,
  }: {
    label: string;
    detail: string;
    icon: ReactNode;
    onClick: () => void;
  }) {
    return (
      <button
        type="button"
        role="menuitem"
        className="workspace-launch-config-item"
        style={{
          width: "100%",
          minHeight: 42,
          display: "grid",
          gridTemplateColumns: "24px minmax(0, 1fr)",
          alignItems: "center",
          gap: 8,
          padding: "6px 7px",
          border: "1px solid transparent",
          borderRadius: "var(--radius-md)",
          background: "transparent",
          color: "var(--text-primary)",
          cursor: "pointer",
          textAlign: "left",
        }}
        onClick={() => {
          onClick();
          onClose();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <span style={styles.iconCell}>{icon}</span>
        <span style={{ minWidth: 0, display: "grid", gap: 2 }}>
          <span style={{ ...styles.rowTitle, display: "block" }}>{label}</span>
          <span style={{ ...styles.rowMeta, display: "block", marginTop: 0 }}>
            {detail}
          </span>
        </span>
      </button>
    );
  }

  return (
    <div
      ref={ref}
      id="new-terminal-launch-menu"
      role="menu"
      aria-label="New terminal launch configurations"
      className="workspace-launch-config-menu"
      style={{
        ...styles.contextMenu,
        width: 286,
        left: Math.min(x, window.innerWidth - 292),
        top: Math.min(y, window.innerHeight - 214),
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div style={styles.contextHeader}>
        <Plus size={14} weight="bold" color="var(--accent-live)" />
        <span style={{ minWidth: 0, display: "grid", gap: 1 }}>
          <span
            style={{
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            New terminal
          </span>
          <span
            style={{
              color: "var(--text-secondary)",
              fontSize: 11,
              fontWeight: 400,
            }}
          >
            Launch configurations
          </span>
        </span>
      </div>
      <MenuItem
        icon={<TerminalWindow size={13} weight="duotone" />}
        label="New terminal"
        detail="Inherit active session context"
        onClick={() => {
          createNewTab();
          setWorkspaceMode("split");
        }}
      />
      <MenuItem
        icon={<FolderOpen size={13} weight="duotone" />}
        label="Project shell"
        detail={
          activeTab?.initialCwd
            ? pathTail(activeTab.initialCwd)
            : "Fresh project terminal"
        }
        onClick={() => {
          createTerminalTab(activeTab?.initialCwd);
          setWorkspaceMode("split");
        }}
      />
      <MenuItem
        icon={<SquaresFour size={13} weight="duotone" />}
        label="Split workbench"
        detail="Open a side-by-side pane"
        onClick={() => {
          splitActivePane("horizontal");
          setWorkspaceMode("split");
        }}
      />
      <MenuItem
        icon={<Browser size={13} weight="duotone" />}
        label="Localhost preview"
        detail="Open beside the active terminal"
        onClick={() => {
          if (splitActivePreviewPane()) setWorkspaceMode("split");
        }}
      />
      <MenuItem
        icon={<Robot size={13} weight="duotone" />}
        label="Codex agent"
        detail="Track a supervised agent terminal"
        onClick={onAgentWorkstream}
      />
      <div
        style={{
          borderTop: "1px solid var(--border-subtle)",
          margin: "6px 2px",
        }}
      />
      <MenuItem
        icon={<TreeStructure size={13} weight="duotone" />}
        label="Project launcher"
        detail="Create a named project session"
        onClick={onProjectLauncher}
      />
    </div>
  );
}

