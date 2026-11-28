import test from "node:test";
import assert from "node:assert/strict";
import {
  snapCanvasCoordinate,
  cloneCanvasNode,
  tabForFreshRestore,
  terminalNodePosition,
  normalizeProjectPath,
  projectNameFromPath,
  generatedProjectNameForRoot,
  isCategoryProjectName,
} from "../src/stores/workspacePureHelpers.ts";

test("snapCanvasCoordinate and terminalNodePosition compute clean grid coordinates", () => {
  assert.equal(snapCanvasCoordinate(42.6), 43);
  assert.deepEqual(terminalNodePosition(0), { x: 120, y: 100 });
  assert.deepEqual(terminalNodePosition(3), { x: 120, y: 900 });
});

test("cloneCanvasNode deep-copies taskBinding without mutating original", () => {
  const orig = { id: "n1", type: "terminal", title: "T", x: 0, y: 0, width: 100, height: 100, taskBinding: { taskId: "TF-1" } };
  const copy = cloneCanvasNode(orig);
  copy.taskBinding.taskId = "TF-2";
  assert.equal(orig.taskBinding.taskId, "TF-1");
});

test("tabForFreshRestore clears runtime terminals and deep-clones splitLayout", () => {
  const tab = {
    id: "t1",
    title: "Main",
    terminals: [{ id: "p1" }],
    splitLayout: { type: "leaf", paneId: "p1" },
  };
  const restored = tabForFreshRestore(tab);
  assert.deepEqual(restored.terminals, []);
  restored.splitLayout.paneId = "p2";
  assert.equal(tab.splitLayout.paneId, "p1");
});

test("project path normalization, naming, and category detection", () => {
  assert.equal(normalizeProjectPath("  /srv/code/termfleet/// "), "/srv/code/termfleet");
  assert.equal(normalizeProjectPath("   "), null);
  assert.equal(projectNameFromPath("/srv/code/termfleet"), "termfleet");
  assert.equal(generatedProjectNameForRoot("/srv/code/termfleet/"), "termfleet");
  assert.equal(isCategoryProjectName("devops"), true);
  assert.equal(isCategoryProjectName("termfleet"), false);
});
