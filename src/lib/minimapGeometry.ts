export interface MinimapNodeBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MinimapViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface MinimapLayout {
  view: { minX: number; minY: number; maxX: number; maxY: number };
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  scale: number;
  ox: number;
  oy: number;
}

export const MINIMAP_WIDTH = 180;
export const MINIMAP_HEIGHT = 110;
export const MINIMAP_PAD = 10;

export function computeMinimapLayout(params: {
  nodes: ReadonlyArray<MinimapNodeBox>;
  viewport: MinimapViewport;
  containerWidth: number;
  containerHeight: number;
  minimapWidth?: number;
  minimapHeight?: number;
  pad?: number;
}): MinimapLayout {
  const {
    nodes,
    viewport,
    containerWidth,
    containerHeight,
    minimapWidth = MINIMAP_WIDTH,
    minimapHeight = MINIMAP_HEIGHT,
    pad = MINIMAP_PAD,
  } = params;
  const vz = viewport.zoom > 0 ? viewport.zoom : 1;
  const view = {
    minX: -viewport.x / vz,
    minY: -viewport.y / vz,
    maxX: (containerWidth - viewport.x) / vz,
    maxY: (containerHeight - viewport.y) / vz,
  };
  let minX = view.minX;
  let minY = view.minY;
  let maxX = view.maxX;
  let maxY = view.maxY;
  for (const node of nodes) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + node.width);
    maxY = Math.max(maxY, node.y + node.height);
  }
  const scale = Math.min(
    (minimapWidth - pad * 2) / Math.max(1, maxX - minX),
    (minimapHeight - pad * 2) / Math.max(1, maxY - minY),
  );
  const ox = pad + (minimapWidth - pad * 2 - (maxX - minX) * scale) / 2;
  const oy = pad + (minimapHeight - pad * 2 - (maxY - minY) * scale) / 2;
  return { view, minX, minY, maxX, maxY, scale, ox, oy };
}

export function minimapWorldRectToBox(
  layout: MinimapLayout,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  return {
    left: layout.ox + (x - layout.minX) * layout.scale,
    top: layout.oy + (y - layout.minY) * layout.scale,
    width: Math.max(2, w * layout.scale),
    height: Math.max(2, h * layout.scale),
  };
}

/**
 * Convert a click/drag point `(localX, localY)` inside the minimap into the
 * main canvas viewport `{ x, y, zoom }` that centers the main viewport on that
 * world coordinate.
 */
export function minimapPointToViewport(params: {
  localX: number;
  localY: number;
  layout: MinimapLayout;
  containerWidth: number;
  containerHeight: number;
  zoom: number;
}): MinimapViewport {
  const { localX, localY, layout, containerWidth, containerHeight, zoom } = params;
  const safeZoom = zoom > 0 ? zoom : 1;
  const safeScale = layout.scale > 0 ? layout.scale : 1;
  const worldX = layout.minX + (localX - layout.ox) / safeScale;
  const worldY = layout.minY + (localY - layout.oy) / safeScale;
  return {
    x: Math.round(containerWidth / 2 - worldX * safeZoom),
    y: Math.round(containerHeight / 2 - worldY * safeZoom),
    zoom: safeZoom,
  };
}
