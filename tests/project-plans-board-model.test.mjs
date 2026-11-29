import test from "node:test";
import assert from "node:assert/strict";
import {
  boardColumnForTask,
  taskAreaForTask,
  taskKindForTask,
  taskOwnersForTask,
  stableOrderedProjects,
  togglePinnedProject,
  watchpostCoverUrl,
  cleanTaskTitle,
} from "../src/lib/projectPlansBoardModel.ts";

test("stableOrderedProjects never reorders projects when one is selected", () => {
  const roots = ["/srv/zeta", "/srv/alpha", "/srv/termfleet", "/srv/beta"];
  const pins = ["/srv/termfleet"];
  const first = stableOrderedProjects(roots, pins);
  assert.deepEqual(first.pinned, ["/srv/termfleet"]);
  assert.deepEqual(first.rest, ["/srv/alpha", "/srv/beta", "/srv/zeta"]);
  // Toggling pins adds/removes deterministically
  assert.deepEqual(togglePinnedProject(pins, "/srv/beta"), ["/srv/termfleet", "/srv/beta"]);
  assert.deepEqual(togglePinnedProject(pins, "/srv/termfleet"), []);
});

test("boardColumnForTask maps Working, Verifying/Review, Blocked, Planned, and Done accurately", () => {
  assert.equal(boardColumnForTask({ status: "done", rawStatus: "Done", title: "A" }), "done");
  assert.equal(boardColumnForTask({ status: "blocked", rawStatus: "Blocked", title: "B" }), "waiting");
  assert.equal(boardColumnForTask({ status: "in-progress", rawStatus: "Verifying", title: "C" }), "review");
  assert.equal(boardColumnForTask({ status: "todo", rawStatus: "Review", title: "D" }), "review");
  assert.equal(boardColumnForTask({ status: "in-progress", rawStatus: "Working", title: "E" }), "working");
  assert.equal(boardColumnForTask({ status: "todo", rawStatus: "Planned", title: "F" }), "todo");
});

test("taskAreaForTask, taskKindForTask, and taskOwnersForTask infer clean visual badges", () => {
  assert.equal(taskAreaForTask({ title: "Redesign task board UI" }), "design");
  assert.equal(taskAreaForTask({ title: "Agents in parallel worktree claims" }), "agents");
  assert.equal(taskKindForTask({ title: "Fix tooltip clipping bug", status: "todo", rawStatus: "Planned" }), "bug");
  assert.equal(taskKindForTask({ title: "Refactor oversized files", status: "in-progress", rawStatus: "Working" }), "cleanup");
  assert.deepEqual(taskOwnersForTask({ title: "Antigravity + Codex bridge" }), ["Ag", "Cx"]);
});

test("watchpostCoverUrl points directly to Watchpost covers and cleanTaskTitle strips progress noise", () => {
  assert.equal(
    watchpostCoverUrl("/media/endlessblink/data/my-projects/termfleet"),
    "http://localhost:6010/api/projects/termfleet/cover",
  );
  assert.equal(
    cleanTaskTitle("TASK P1: Fix tooltip clipping — Progress: built and tested"),
    "Fix tooltip clipping",
  );
});
