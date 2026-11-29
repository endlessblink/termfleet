import test from "node:test";
import assert from "node:assert/strict";
import { computeTooltipPosition } from "../src/ui/tooltipPosition.ts";

const VIEWPORT = { width: 1280, height: 800 };

test("clamps left-edge rail icon tooltip inside the viewport instead of clipping", () => {
  // Left icon rail button near x=8..40 (like "Git work monitor")
  const pos = computeTooltipPosition({
    triggerRect: { left: 8, top: 220, right: 40, bottom: 252, width: 32, height: 32 },
    tooltipSize: { width: 120, height: 26 },
    viewport: VIEWPORT,
  });
  assert.equal(pos.left, 8);
  assert.equal(pos.placement, "above");
  assert.equal(pos.top, 220 - 6 - 26);
});

test("clamps right-edge button tooltip inside the viewport", () => {
  const pos = computeTooltipPosition({
    triggerRect: { left: 1244, top: 200, right: 1276, bottom: 232, width: 32, height: 32 },
    tooltipSize: { width: 140, height: 26 },
    viewport: VIEWPORT,
  });
  assert.equal(pos.left, 1280 - 8 - 140);
  assert.equal(pos.placement, "above");
});

test("flips to below when trigger is near the top edge", () => {
  const pos = computeTooltipPosition({
    triggerRect: { left: 400, top: 10, right: 432, bottom: 38, width: 32, height: 28 },
    tooltipSize: { width: 100, height: 26 },
    viewport: VIEWPORT,
  });
  assert.equal(pos.placement, "below");
  assert.equal(pos.top, 38 + 6);
  assert.equal(pos.left, 366);
});

test("stays above and clamps vertically near the bottom edge", () => {
  const pos = computeTooltipPosition({
    triggerRect: { left: 400, top: 760, right: 432, bottom: 792, width: 32, height: 32 },
    tooltipSize: { width: 100, height: 26 },
    viewport: VIEWPORT,
  });
  assert.equal(pos.placement, "above");
  assert.equal(pos.top, 760 - 6 - 26);
});

test("centers normally when trigger has plenty of room on all sides", () => {
  const pos = computeTooltipPosition({
    triggerRect: { left: 500, top: 300, right: 540, bottom: 332, width: 40, height: 32 },
    tooltipSize: { width: 100, height: 24 },
    viewport: VIEWPORT,
  });
  assert.deepEqual(pos, { left: 470, top: 270, placement: "above" });
});


test("never produces negative coordinates even when tooltip is wider than viewport", () => {
  const pos = computeTooltipPosition({
    triggerRect: { left: 2, top: 2, right: 20, bottom: 20, width: 18, height: 18 },
    tooltipSize: { width: 280, height: 40 },
    viewport: { width: 200, height: 100 },
  });
  assert.equal(pos.left, 8);
  assert.equal(pos.top, 26);
});
