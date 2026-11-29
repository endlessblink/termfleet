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
  isLegacyAnonymousRecoveredTab,
  withoutLegacyRecoveredTabs,
  pathBelongsToProject,
  bestProjectGroupForPath,
  disambiguateGeneratedProjectNames,
  projectIdFromPath,
  isScratchPath,
  isCommonNonProjectChild,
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


test("withoutLegacyRecoveredTabs filters anonymous recovered tabs only", () => {
  const tabs = [
    { id: "recovered-tab-1", title: "Old" },
    { id: "t-2", title: "Recovered" },
    { id: "t-3", title: "Recovered", initialCwd: "/srv/app" },
    { id: "t-4", title: "TermFleet" },
  ];
  assert.equal(isLegacyAnonymousRecoveredTab(tabs[0]), true);
  assert.equal(isLegacyAnonymousRecoveredTab(tabs[2]), false);
  assert.deepEqual(
    withoutLegacyRecoveredTabs(tabs).map((t) => t.id),
    ["t-3", "t-4"],
  );
});

test("pathBelongsToProject and bestProjectGroupForPath pick deepest non-shallow project", () => {
  assert.equal(pathBelongsToProject("/srv/devops/termfleet/src", "/srv/devops/termfleet"), true);
  assert.equal(pathBelongsToProject("/srv/devops/termfleet-2", "/srv/devops/termfleet"), false);
  const groups = [
    { id: "g1", name: "devops", projectRoot: "/srv/devops" },
    { id: "g2", name: "termfleet", projectRoot: "/srv/devops/termfleet" },
  ];
  assert.equal(bestProjectGroupForPath("/srv/devops/termfleet/src", groups)?.id, "g2");
  assert.equal(bestProjectGroupForPath("/srv/devops/other-app", groups), undefined);
});

test("disambiguateGeneratedProjectNames appends parent dir for colliding names", () => {
  const groups = [
    { id: "g1", name: "app", projectRoot: "/srv/alpha/app" },
    { id: "g2", name: "app", projectRoot: "/srv/beta/app" },
    { id: "g3", name: "unique", projectRoot: "/srv/unique" },
  ];
  const result = disambiguateGeneratedProjectNames(groups);
  assert.equal(result[0].name, "app · alpha");
  assert.equal(result[1].name, "app · beta");
  assert.equal(result[2].name, "unique");
});

test("projectIdFromPath avoids collisions and isScratchPath / isCommonNonProjectChild match expected paths", () => {
  const id1 = projectIdFromPath("/srv/a", []);
  const id2 = projectIdFromPath("/srv/a", [{ id: id1 }]);
  assert.notEqual(id1, id2);
  assert.equal(id2, `${id1}-2`);
  assert.equal(isScratchPath("/tmp/foo"), true);
  assert.equal(isScratchPath("/srv/termfleet"), false);
  assert.equal(isCommonNonProjectChild("src-tauri"), true);
  assert.equal(isCommonNonProjectChild("termfleet"), false);
});
