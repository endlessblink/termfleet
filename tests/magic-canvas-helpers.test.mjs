import test from "node:test";
import assert from "node:assert/strict";
import {
  rectsIntersect,
  firstTaskIdFromText,
  mapTerminalRenderScaleForZoom,
  workstreamLabel,
  clamp,
  snapTerminalPixel,
  clampNodeSize,
  nextNodePosition,
  visibleTaskOptions,
} from "../src/components/magicCanvasHelpers.ts";

test("rectsIntersect detects overlapping and disjoint rectangles", () => {
  assert.equal(
    rectsIntersect({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, { minX: 5, minY: 5, maxX: 15, maxY: 15 }),
    true,
  );
  assert.equal(
    rectsIntersect({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, { minX: 11, minY: 0, maxX: 20, maxY: 10 }),
    false,
  );
});

test("firstTaskIdFromText extracts first task ID token", () => {
  assert.equal(firstTaskIdFromText(null, "working on TF-181 now"), "TF-181");
  assert.equal(firstTaskIdFromText("no task here"), undefined);
});

test("clampNodeSize enforces per-type minimum sizes", () => {
  assert.deepEqual(clampNodeSize("terminal", 100, 100), { width: 1180, height: 720 });
  assert.deepEqual(clampNodeSize("note", 300.4, 200.6), { width: 300, height: 201 });
});

test("snapTerminalPixel rounds terminal coordinates only at zoom 1", () => {
  assert.equal(snapTerminalPixel(12.6, "terminal", 1), 13);
  assert.equal(snapTerminalPixel(12.6, "terminal", 0.5), 12.6);
  assert.equal(snapTerminalPixel(12.6, "note", 1), 12.6);
});

test("mapTerminalRenderScaleForZoom bounds render scale between 1 and 2", () => {
  assert.equal(mapTerminalRenderScaleForZoom(0.5), 1);
  assert.equal(mapTerminalRenderScaleForZoom(1.5), 1.5);
  assert.equal(mapTerminalRenderScaleForZoom(4), 2);
  assert.equal(mapTerminalRenderScaleForZoom(Number.NaN), 1);
});

test("workstreamLabel, clamp, nextNodePosition, and visibleTaskOptions behave predictably", () => {
  assert.equal(workstreamLabel("claude"), "Claude");
  assert.equal(workstreamLabel("opencode"), "OpenCode");
  assert.equal(workstreamLabel("shell"), "Shell");
  assert.equal(workstreamLabel(undefined), "Codex");
  assert.equal(clamp(5, 0, 3), 3);
  assert.deepEqual(nextNodePosition(0), { x: 120, y: 90 });

  const tasks = [
    { id: "TF-2", title: "Beta", status: "todo", rawStatus: "Planned" },
    { id: "TF-1", title: "Alpha", status: "in-progress", rawStatus: "Working" },
  ];
  const ranked = visibleTaskOptions(tasks, "TF-2");
  assert.equal(ranked[0].id, "TF-2");
});
