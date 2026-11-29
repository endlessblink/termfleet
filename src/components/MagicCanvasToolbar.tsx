import {
AlignHorizontalJustifyCenter,
AlignHorizontalJustifyStart,
AlignVerticalJustifyCenter,
AlignVerticalJustifyStart,
ChevronRight,
Columns3,
Eraser,
FileText,
Layers3,
NotebookText,
PenLine,
Rows3,
StretchHorizontal,
StretchVertical,
TerminalSquare,
Wand2
} from "lucide-react";
import type { CanvasNode } from "../lib/types";
import { useWorkspaceStore } from "../stores/workspace";
import { styles } from "./magicCanvasStyles";
// The "Agent runs" counter panels were removed as noise (owner, 2026-10-10).
import type { Dispatch,RefObject,SetStateAction } from "react";

export interface MagicCanvasToolbarProps {
  toolbarRef: RefObject<HTMLDivElement | null>;
  toolbarOpen: boolean;
  setToolbarOpen: Dispatch<SetStateAction<boolean>>;
  tidyMenuOpen: boolean;
  setTidyMenuOpen: Dispatch<SetStateAction<boolean>>;
  addNote: () => void;
  addTerminal: () => void;
  addFile: () => void;
  addBoard: () => void;
  canTidyCanvas: boolean;
  canArrangeProjectRow: boolean;
  projectRowGroupId: string | null;
  canArrangeCanvasProjectLanes: boolean;
  arrangeProjectRow: (groupId: string) => void;
  arrangeCanvasProjectLanes: () => void;
  openCleanupInAgents: () => void;
  selectedCanvasNodes: CanvasNode[];
  selectedCanvasNodeIds: string[];
  selectionToolbarAnchor: { left: number; top: number } | null;
  canDistributeCanvasNodes: boolean;
  alignCanvasNodes: (nodeIds: string[], mode: "left" | "center-x" | "right" | "top" | "center-y" | "bottom") => void;
  distributeCanvasNodes: (nodeIds: string[], mode: "horizontal" | "vertical") => void;
}

export function MagicCanvasToolbar({
  toolbarRef,
  toolbarOpen,
  setToolbarOpen,
  tidyMenuOpen,
  setTidyMenuOpen,
  addNote,
  addTerminal,
  addFile,
  addBoard,
  canTidyCanvas,
  canArrangeProjectRow,
  projectRowGroupId,
  canArrangeCanvasProjectLanes,
  arrangeProjectRow,
  arrangeCanvasProjectLanes,
  openCleanupInAgents,
  selectedCanvasNodes,
  selectedCanvasNodeIds,
  selectionToolbarAnchor,
  canDistributeCanvasNodes,
  alignCanvasNodes,
  distributeCanvasNodes,
}: MagicCanvasToolbarProps) {
  return (
    <>
      <div
        ref={toolbarRef}
        className={`magic-canvas-glass magic-canvas-toolbar${toolbarOpen ? "" : " magic-canvas-toolbar-collapsed"}`}
        style={{
          ...styles.toolbar,
          ...(toolbarOpen ? null : styles.toolbarCollapsed),
        }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="magic-canvas-chip"
          style={styles.mapChip}
          title={toolbarOpen ? "Hide map tools" : "Show map tools"}
          aria-label={toolbarOpen ? "Hide map tools" : "Show map tools"}
          aria-expanded={toolbarOpen}
          onClick={() => setToolbarOpen((open) => !open)}
        >
          <Layers3 size={16} strokeWidth={1.8} />
          <span style={styles.srOnly}>Map</span>
          <ChevronRight
            size={12}
            strokeWidth={2}
            style={{
              opacity: 0.5,
              transform: toolbarOpen ? "rotate(180deg)" : "none",
              transition: "transform var(--motion-med)",
            }}
          />
        </button>
        {toolbarOpen && (
          <>
            <span style={styles.toolbarDivider} aria-hidden="true" />
            <button
              className="magic-canvas-button"
              style={styles.toolButton}
              title="Add a terminal to the map"
              aria-label="Add terminal"
              onClick={addTerminal}
            >
              <TerminalSquare size={17} strokeWidth={1.7} />
              <span style={styles.srOnly}>Terminal</span>
            </button>
            <button
              className="magic-canvas-button"
              style={styles.toolButton}
              title="Add a note to the map"
              aria-label="Add note"
              onClick={addNote}
            >
              <NotebookText size={17} strokeWidth={1.7} />
              <span style={styles.srOnly}>Note</span>
            </button>
            <button
              className="magic-canvas-button"
              style={styles.toolButton}
              title="Add a drawing board to the map"
              aria-label="Add drawing board"
              onClick={addBoard}
            >
              <PenLine size={17} strokeWidth={1.7} />
              <span style={styles.srOnly}>Board</span>
            </button>
            <button
              className="magic-canvas-button"
              style={styles.toolButton}
              title="Add a file to the map"
              aria-label="Add file"
              onClick={addFile}
            >
              <FileText size={17} strokeWidth={1.7} />
              <span style={styles.srOnly}>File</span>
            </button>
            <span style={styles.toolbarDivider} aria-hidden="true" />
            <div style={{ position: "relative" }}>
              <button
                className="magic-canvas-button"
                style={{
                  ...styles.toolButton,
                  ...(!canTidyCanvas ? styles.buttonDisabled : null),
                }}
                title="Tidy everything on this map"
                aria-label="Tidy everything on this map"
                aria-haspopup="menu"
                aria-expanded={tidyMenuOpen}
                disabled={!canTidyCanvas}
                onClick={() => setTidyMenuOpen((open) => !open)}
              >
                <Wand2 size={17} strokeWidth={1.7} />
                <span style={styles.srOnly}>Tidy</span>
              </button>
              {tidyMenuOpen && (
                <div
                  className="magic-canvas-glass"
                  style={styles.tidyMenu}
                  role="menu"
                >
                  <button
                    className="magic-canvas-button"
                    style={{
                      ...styles.tidyMenuItem,
                      ...(!canArrangeProjectRow ? styles.buttonDisabled : null),
                    }}
                    role="menuitem"
                    aria-label="Arrange this project's cards in one row"
                    disabled={!canArrangeProjectRow}
                    onClick={() => {
                      if (projectRowGroupId)
                        arrangeProjectRow(projectRowGroupId);
                      setTidyMenuOpen(false);
                    }}
                  >
                    <Rows3 size={14} strokeWidth={1.8} />
                    Line this project up in a row
                  </button>
                  <button
                    className="magic-canvas-button"
                    style={{
                      ...styles.tidyMenuItem,
                      ...(!canArrangeCanvasProjectLanes
                        ? styles.buttonDisabled
                        : null),
                    }}
                    role="menuitem"
                    aria-label="Group every card into project lanes"
                    disabled={!canArrangeCanvasProjectLanes}
                    onClick={() => {
                      arrangeCanvasProjectLanes();
                      setTidyMenuOpen(false);
                    }}
                  >
                    <Columns3 size={14} strokeWidth={1.8} />
                    Group every project into lanes
                  </button>
                </div>
              )}
            </div>
            <button
              className="magic-canvas-button"
              style={styles.toolButton}
              title="Close the terminals that are idle and safe to close"
              aria-label="Clean up idle terminals"
              onClick={() => {
                openCleanupInAgents();
                useWorkspaceStore.getState().setWorkspaceMode("agents");
              }}
            >
              <Eraser size={17} strokeWidth={1.7} />
              <span style={styles.srOnly}>Clean up</span>
            </button>
          </>
        )}
      </div>

      {selectionToolbarAnchor && (
        <div
          className="magic-canvas-glass"
          style={{
            ...styles.selectionToolbar,
            left: selectionToolbarAnchor.left,
            top: selectionToolbarAnchor.top,
          }}
          onMouseDown={(event) => event.stopPropagation()}
          role="toolbar"
          aria-label="Arrange selected items"
        >
          <span style={styles.selectionCount}>
            {selectedCanvasNodes.length} selected
          </span>
          <span style={styles.toolbarDivider} aria-hidden="true" />
          <button
            className="magic-canvas-button"
            style={styles.iconButton}
            title="Line their left edges up"
            aria-label="Line their left edges up"
            onClick={() => alignCanvasNodes(selectedCanvasNodeIds, "left")}
          >
            <AlignHorizontalJustifyStart size={14} strokeWidth={1.8} />
          </button>
          <button
            className="magic-canvas-button"
            style={styles.iconButton}
            title="Line their top edges up"
            aria-label="Line their top edges up"
            onClick={() => alignCanvasNodes(selectedCanvasNodeIds, "top")}
          >
            <AlignVerticalJustifyStart size={14} strokeWidth={1.8} />
          </button>
          <button
            className="magic-canvas-button"
            style={styles.iconButton}
            title="Centre them side to side"
            aria-label="Centre them side to side"
            onClick={() => alignCanvasNodes(selectedCanvasNodeIds, "center-x")}
          >
            <AlignHorizontalJustifyCenter size={14} strokeWidth={1.8} />
          </button>
          <button
            className="magic-canvas-button"
            style={styles.iconButton}
            title="Centre them top to bottom"
            aria-label="Centre them top to bottom"
            onClick={() => alignCanvasNodes(selectedCanvasNodeIds, "center-y")}
          >
            <AlignVerticalJustifyCenter size={14} strokeWidth={1.8} />
          </button>
          {canDistributeCanvasNodes && (
            <>
              <span style={styles.toolbarDivider} aria-hidden="true" />
              <button
                className="magic-canvas-button"
                style={styles.iconButton}
                title="Even out the gaps left to right"
                aria-label="Even out the gaps left to right"
                onClick={() =>
                  distributeCanvasNodes(selectedCanvasNodeIds, "horizontal")
                }
              >
                <StretchHorizontal size={14} strokeWidth={1.8} />
              </button>
              <button
                className="magic-canvas-button"
                style={styles.iconButton}
                title="Even out the gaps top to bottom"
                aria-label="Even out the gaps top to bottom"
                onClick={() =>
                  distributeCanvasNodes(selectedCanvasNodeIds, "vertical")
                }
              >
                <StretchVertical size={14} strokeWidth={1.8} />
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}
