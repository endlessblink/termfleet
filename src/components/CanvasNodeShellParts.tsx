import type { MouseEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CanvasNode } from "../lib/types";
import {
  handleStyle,
  type ResizeDirection,
  type TerminalOverlayBounds,
} from "./magicCanvasHelpers";
import { styles } from "./magicCanvasStyles";

export function CanvasNodeLiveOverlay({
  shouldOverlayTerminal,
  terminalOverlayRoot,
  terminalOverlayBounds,
  liveTerminalComponent,
  nodeId,
}: {
  shouldOverlayTerminal: boolean;
  terminalOverlayRoot: HTMLDivElement | null;
  terminalOverlayBounds: TerminalOverlayBounds | null;
  liveTerminalComponent: ReactNode;
  nodeId: string;
}) {
  if (
    !shouldOverlayTerminal ||
    !terminalOverlayRoot ||
    !terminalOverlayBounds ||
    !liveTerminalComponent
  ) {
    return null;
  }
  return createPortal(
    <div
      data-testid="canvas-terminal-live-overlay"
      data-node-id={nodeId}
      style={{
        ...styles.terminalOverlayPane,
        left: terminalOverlayBounds.left,
        top: terminalOverlayBounds.top,
        width: terminalOverlayBounds.width,
        height: terminalOverlayBounds.height,
      }}
    >
      {liveTerminalComponent}
    </div>,
    terminalOverlayRoot,
  );
}

const RESIZE_DIRECTIONS: ResizeDirection[] = [
  "n",
  "s",
  "e",
  "w",
  "ne",
  "nw",
  "se",
  "sw",
];

export function CanvasNodeResizeHandles({
  selected,
  isResizing,
  node,
  onResizeMouseDown,
}: {
  selected: boolean;
  isResizing: boolean;
  node: CanvasNode;
  onResizeMouseDown: (event: MouseEvent, direction: ResizeDirection) => void;
}) {
  if (!selected) return null;
  return (
    <>
      {RESIZE_DIRECTIONS.map((direction) => (
        <div
          key={direction}
          style={handleStyle(direction, styles)}
          onMouseDown={(event) => onResizeMouseDown(event, direction)}
          title={`Resize ${direction.toUpperCase()}`}
        />
      ))}
      {isResizing && (
        <div style={styles.sizeBadge}>
          {Math.round(node.width)} × {Math.round(node.height)}
        </div>
      )}
    </>
  );
}
