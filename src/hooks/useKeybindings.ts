import {
  cycleRecentTerminal,
  cycleSortActiveGroup,
  focusGroupByIndex,
  focusListTerminal,
  focusNextAttentionTerminal,
  moveActiveTerminalInGroup,
  recentTerminalCycle,
} from "../lib/terminalNavigationActions";
import { digitShortcutIndex } from "../lib/terminalNavigation";
import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useWorkspaceStore, createNewTab, splitActivePane, closeActivePane } from "../stores/workspace";
import { calculatePaneBounds, findAdjacentPane } from "../lib/splitUtils";
import { terminalHasKeyboardFocus } from "../lib/terminalFocus";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toLowerCase();
  return tagName === "input" ||
    tagName === "textarea" ||
    tagName === "select" ||
    target.isContentEditable;
}

function isGeneratedBlankTerminalTab(store: ReturnType<typeof useWorkspaceStore.getState>): boolean {
  const tab = store.tabs.find((candidate) => candidate.id === store.activeTabId);
  return Boolean(
    tab &&
    tab.title === "Terminal" &&
    !tab.initialCwd &&
    !tab.workstream
  );
}

async function toggleWindowFullscreen() {
  if (isTauriRuntime()) {
    const currentWindow = getCurrentWindow();
    await currentWindow.setFullscreen(!(await currentWindow.isFullscreen()));
    return;
  }

  if (document.fullscreenElement) {
    await document.exitFullscreen();
  } else {
    await document.documentElement.requestFullscreen();
  }
}

export function useKeybindings() {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // F11 is the app/window fullscreen escape hatch, so it must work even
      // when the hidden terminal input has focus.
      if (e.key === "F11") {
        e.preventDefault();
        void toggleWindowFullscreen().catch((error) => {
          console.error("Failed to toggle fullscreen:", error);
        });
        return;
      }

      const store = useWorkspaceStore.getState();
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      // Reserved cockpit chords also work inside terminals. Plain terminal control
      // keys retain their existing guard below. A modal/form owns its keyboard.
      if (e.ctrlKey && e.altKey && !e.metaKey && !e.getModifierState("AltGraph")) {
        if (e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          e.preventDefault();
          e.stopImmediatePropagation();
          moveActiveTerminalInGroup(e.key === "ArrowUp" ? -1 : 1);
          return;
        }
        if (!e.shiftKey) {
          const groupIdx = digitShortcutIndex(e);
          if (groupIdx !== null) {
            e.preventDefault();
            e.stopImmediatePropagation();
            focusGroupByIndex(groupIdx);
            return;
          }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            e.stopImmediatePropagation();
            focusListTerminal(e.key === "ArrowUp" ? -1 : 1);
            return;
          }
          if (e.key === "s" || e.key === "S" || e.code === "KeyS") {
            e.preventDefault();
            e.stopImmediatePropagation();
            cycleSortActiveGroup();
            return;
          }
          if (["PageDown", "PageUp", "Home", "n", "N"].includes(e.key)) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (e.key === "PageDown" || e.key === "PageUp") cycleRecentTerminal(e.key === "PageDown" ? 1 : -1);
            else if (e.key === "Home") focusNextAttentionTerminal();
            else window.dispatchEvent(new CustomEvent("workspace:new-agent-terminal"));
            return;
          }
        }
      }

      if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === "z") {
        const terminalFocused = terminalHasKeyboardFocus();
        const restoringAfterLastClose =
          terminalFocused &&
          store.recentlyClosed.length > 0 &&
          isGeneratedBlankTerminalTab(store);
        if (terminalFocused && !restoringAfterLastClose) return;
        if (isEditableTarget(e.target) && !restoringAfterLastClose) return;
        if (store.restoreLastClosed()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }

      // When a terminal owns the keyboard, every key belongs to the program
      // inside it (zellij, vim, the shell). Bail so the app never steals Ctrl+T,
      // Ctrl+W, Ctrl+Tab, Alt+Arrow, etc. from a focused terminal — that was the
      // "Ctrl+T closes zellij" bug. App shortcuts resume when focus is elsewhere
      // (sidebar, file explorer, command bar). Click out of the terminal to use
      // them, or use the on-screen affordances.
      if (terminalHasKeyboardFocus()) return;

      // Meta+E — open a project folder without letting the desktop launcher consume it.
      if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        e.stopPropagation();
        window.dispatchEvent(new CustomEvent("workspace:open-project-folder"));
        return;
      }

      if (e.key === "Delete" && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        if (isEditableTarget(e.target)) return;
        const selectedIds = new Set(
          store.canvasState.selectedNodeIds ??
          (store.canvasState.selectedNodeId ? [store.canvasState.selectedNodeId] : [])
        );
        const terminalTabIds = Array.from(new Set(
          store.canvasState.nodes
            .filter((node) => selectedIds.has(node.id) && node.type === "terminal" && node.terminalTabId)
            .map((node) => node.terminalTabId as string)
        ));
        if (terminalTabIds.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        void Promise.all(terminalTabIds.map((tabId) => store.closeTerminalSession(tabId)))
          .finally(() => {
            document.body.tabIndex = -1;
            document.body.focus();
          });
        return;
      }

      // Ctrl+T — New tab
      if (e.ctrlKey && !e.shiftKey && e.key === "t") {
        e.preventDefault();
        createNewTab();
        return;
      }

      // Ctrl+W — Close active tab
      if (e.ctrlKey && !e.shiftKey && e.key === "w") {
        e.preventDefault();
        if (store.activeTabId) {
          store.closeTerminalSession(store.activeTabId);
        }
        return;
      }

      // Ctrl+Tab — Next tab
      if (e.ctrlKey && !e.shiftKey && e.key === "Tab") {
        e.preventDefault();
        const { tabs, activeTabId } = store;
        if (tabs.length < 2) return;
        const idx = tabs.findIndex((t) => t.id === activeTabId);
        const nextIdx = (idx + 1) % tabs.length;
        store.setActiveTab(tabs[nextIdx].id);
        return;
      }

      // Ctrl+Shift+Tab — Previous tab
      if (e.ctrlKey && e.shiftKey && e.key === "Tab") {
        e.preventDefault();
        const { tabs, activeTabId } = store;
        if (tabs.length < 2) return;
        const idx = tabs.findIndex((t) => t.id === activeTabId);
        const prevIdx = (idx - 1 + tabs.length) % tabs.length;
        store.setActiveTab(tabs[prevIdx].id);
        return;
      }

      // Ctrl+Shift+E — Split horizontal (side by side)
      if (e.ctrlKey && e.shiftKey && e.key === "E") {
        e.preventDefault();
        splitActivePane("horizontal");
        return;
      }

      // Ctrl+Shift+O — Split vertical (stacked)
      if (e.ctrlKey && e.shiftKey && (e.key === "O" || e.key === "o")) {
        e.preventDefault();
        splitActivePane("vertical");
        return;
      }

      // Ctrl+Shift+W — Close active pane
      if (e.ctrlKey && e.shiftKey && e.key === "W") {
        e.preventDefault();
        closeActivePane();
        return;
      }

      // Alt+Arrow — Navigate between panes
      if (e.altKey && !e.ctrlKey && !e.shiftKey) {
        const directionMap: Record<string, "up" | "down" | "left" | "right"> = {
          ArrowUp: "up",
          ArrowDown: "down",
          ArrowLeft: "left",
          ArrowRight: "right",
        };
        const direction = directionMap[e.key];
        if (direction) {
          e.preventDefault();
          const tab = store.tabs.find((t) => t.id === store.activeTabId);
          if (!tab) return;

          // Need container size — use the terminal area element
          const area = document.querySelector(".terminal-area");
          if (!area) return;
          const rect = area.getBoundingClientRect();

          const bounds = calculatePaneBounds(tab.splitLayout, {
            left: 0,
            top: 0,
            width: rect.width,
            height: rect.height,
          });

          const adjacent = findAdjacentPane(bounds, tab.activePaneId, direction);
          if (adjacent) {
            store.setActivePane(tab.id, adjacent);
          }
          return;
        }
      }

    }

    const endCycle = (e: KeyboardEvent) => { if (!e.ctrlKey || !e.altKey) recentTerminalCycle.reset(); };
    const resetCycle = () => recentTerminalCycle.reset();
    window.addEventListener("keyup", endCycle, true);
    window.addEventListener("blur", resetCycle);
    window.addEventListener("pointerdown", resetCycle, true);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", endCycle, true);
      window.removeEventListener("blur", resetCycle);
      window.removeEventListener("pointerdown", resetCycle, true);
      recentTerminalCycle.reset();
    };
  }, []);
}
