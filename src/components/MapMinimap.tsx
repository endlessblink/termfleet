import { useCallback, useRef } from "react";
import {
  computeMinimapLayout,
  minimapPointToViewport,
  minimapWorldRectToBox,
  type MinimapNodeBox,
  type MinimapViewport,
} from "../lib/minimapGeometry";
import { styles } from "./magicCanvasStyles";

export function MapMinimap({
  nodes,
  viewport,
  containerWidth,
  containerHeight,
  onNavigateViewport,
}: {
  nodes: ReadonlyArray<MinimapNodeBox>;
  viewport: MinimapViewport;
  containerWidth: number;
  containerHeight: number;
  onNavigateViewport: (next: MinimapViewport) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const layout = computeMinimapLayout({
    nodes,
    viewport,
    containerWidth,
    containerHeight,
  });

  // Snapshot the layout on pointer-down so dragging inside the minimap moves
  // smoothly without the world bounds shifting underneath the pointer mid-drag.
  const dragLayoutRef = useRef(layout);

  const navigateToClientPoint = useCallback(
    (clientX: number, clientY: number, activeLayout: typeof layout) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      onNavigateViewport(
        minimapPointToViewport({
          localX,
          localY,
          layout: activeLayout,
          containerWidth,
          containerHeight,
          zoom: viewport.zoom,
        }),
      );
    },
    [containerHeight, containerWidth, onNavigateViewport, viewport.zoom],
  );

  if (nodes.length === 0 || containerWidth <= 0 || containerHeight <= 0) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      style={{
        ...styles.minimap,
        pointerEvents: "auto",
        cursor: "pointer",
        userSelect: "none",
      }}
      data-testid="map-minimap"
      role="slider"
      aria-label="Map minimap — click or drag to pan"
      aria-valuenow={Math.round(viewport.zoom * 100)}
      title="Click or drag to move across the map"
      onPointerDown={(event) => {
        event.stopPropagation();
        event.preventDefault();
        draggingRef.current = true;
        dragLayoutRef.current = layout;
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Synthetic test events may not have an active pointer id
        }
        navigateToClientPoint(event.clientX, event.clientY, layout);
      }}
      onPointerMove={(event) => {
        if (!draggingRef.current) return;
        event.stopPropagation();
        navigateToClientPoint(event.clientX, event.clientY, dragLayoutRef.current);
      }}
      onPointerUp={(event) => {
        if (!draggingRef.current) return;
        event.stopPropagation();
        draggingRef.current = false;
        try {
          event.currentTarget.releasePointerCapture(event.pointerId);
        } catch {
          // Ignore if capture was already released
        }
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
      }}
      onClick={(event) => {
        event.stopPropagation();
      }}
    >
      {nodes.map((node) => (
        <span
          key={node.id}
          style={{
            position: "absolute",
            pointerEvents: "none",
            ...minimapWorldRectToBox(layout, node.x, node.y, node.width, node.height),
            border: "1px dashed var(--border-strong)",
            borderRadius: 3,
          }}
        />
      ))}
      <span
        data-testid="map-minimap-viewport"
        style={{
          position: "absolute",
          pointerEvents: "none",
          ...minimapWorldRectToBox(
            layout,
            layout.view.minX,
            layout.view.minY,
            layout.view.maxX - layout.view.minX,
            layout.view.maxY - layout.view.minY,
          ),
          border: "1.5px solid var(--text-muted)",
          borderRadius: 5,
        }}
      />
    </div>
  );
}
