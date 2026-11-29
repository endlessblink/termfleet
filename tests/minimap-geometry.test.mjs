import test from "node:test";
import assert from "node:assert/strict";
import {
  computeMinimapLayout,
  minimapWorldRectToBox,
  minimapPointToViewport,
} from "../src/lib/minimapGeometry.ts";

test("clicking a node's center on the minimap centers the main viewport on that node", () => {
  const nodes = [
    { id: "n1", x: 0, y: 0, width: 1000, height: 600 },
    { id: "n2", x: 3000, y: 2000, width: 1000, height: 600 },
  ];
  const containerWidth = 1200;
  const containerHeight = 800;
  const viewport = { x: 0, y: 0, zoom: 1 };

  const layout = computeMinimapLayout({
    nodes,
    viewport,
    containerWidth,
    containerHeight,
  });

  // Compute where n2's center sits inside the minimap
  const n2Box = minimapWorldRectToBox(layout, 3000, 2000, 1000, 600);
  const clickX = n2Box.left + n2Box.width / 2;
  const clickY = n2Box.top + n2Box.height / 2;

  const next = minimapPointToViewport({
    localX: clickX,
    localY: clickY,
    layout,
    containerWidth,
    containerHeight,
    zoom: viewport.zoom,
  });

  // Center of n2 is world (3500, 2300). Viewport x = 1200/2 - 3500 = -2900; y = 800/2 - 2300 = -1900.
  assert.equal(next.x, -2900);
  assert.equal(next.y, -1900);
  assert.equal(next.zoom, 1);
});

test("minimap navigation preserves non-1 zoom level accurately", () => {
  const nodes = [{ id: "n1", x: 1000, y: 500, width: 400, height: 200 }];
  const containerWidth = 1000;
  const containerHeight = 600;
  const viewport = { x: 0, y: 0, zoom: 0.5 };

  const layout = computeMinimapLayout({
    nodes,
    viewport,
    containerWidth,
    containerHeight,
  });

  const n1Box = minimapWorldRectToBox(layout, 1000, 500, 400, 200);
  const next = minimapPointToViewport({
    localX: n1Box.left + n1Box.width / 2,
    localY: n1Box.top + n1Box.height / 2,
    layout,
    containerWidth,
    containerHeight,
    zoom: 0.5,
  });

  // World center of n1 = (1200, 600). At zoom 0.5: x = 500 - 600 = -100; y = 300 - 300 = 0.
  assert.equal(next.x, -100);
  assert.equal(next.y, 0);
  assert.equal(next.zoom, 0.5);
});
