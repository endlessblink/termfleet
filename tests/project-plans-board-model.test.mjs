import test from "node:test";
import assert from "node:assert/strict";
import {
  boardColumnForTask,
  calmColumnForTask,
  isWaitingOnNoam,
  isWorktreeProjectPath,
  taskAreaForTask,
  taskKindForTask,
  taskNoteCount,
  taskOwnersForTask,
  matchesOwnerFilter,
  splitProjectsByOpenWork,
  stableOrderedProjects,
  togglePinnedProject,
  watchpostCoverUrl,
  cleanTaskTitle,
  formatCardTitle,
  sortTasksForBoard,
  projectCategoryFromRoot,
  groupProjectsByCategory,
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


test("sortTasksForBoard sorts by priority, newest ID, or ascending ID cleanly", () => {
  const sample = [
    { id: "S2.10", priority: "P2" },
    { id: "S2.129", priority: "P1" },
    { id: "S2.3", priority: undefined },
  ];
  assert.deepEqual(
    sortTasksForBoard(sample, "priority").map((t) => t.id),
    ["S2.129", "S2.10", "S2.3"],
  );
  assert.deepEqual(
    sortTasksForBoard(sample, "newest").map((t) => t.id),
    ["S2.129", "S2.10", "S2.3"],
  );
  assert.deepEqual(
    sortTasksForBoard(sample, "id").map((t) => t.id),
    ["S2.3", "S2.10", "S2.129"],
  );
});

test("matchesOwnerFilter filters by specific owner, unassigned, or all", () => {
  const agTask = { title: "Antigravity helper board lifecycle" };
  const unassignedTask = { title: "Fix scrollbar jitter" };
  const noamTask = { title: "Approve design with נועם" };

  assert.equal(matchesOwnerFilter(agTask, "all"), true);
  assert.equal(matchesOwnerFilter(agTask, "Ag"), true);
  assert.equal(matchesOwnerFilter(agTask, "Cx"), false);
  assert.equal(matchesOwnerFilter(agTask, "none"), false);

  assert.equal(matchesOwnerFilter(unassignedTask, "none"), true);
  assert.equal(matchesOwnerFilter(unassignedTask, "Ag"), false);

  assert.equal(matchesOwnerFilter(noamTask, "N"), true);
  assert.equal(matchesOwnerFilter(noamTask, "none"), false);
});

test("calmColumnForTask, isWaitingOnNoam, taskNoteCount, and splitProjectsByOpenWork match calm design rules", () => {
  assert.equal(calmColumnForTask({ status: "blocked", rawStatus: "Blocked", title: "Wait" }), "todo");
  assert.equal(isWaitingOnNoam({ status: "blocked", rawStatus: "Blocked", title: "Wait" }), true);
  assert.equal(calmColumnForTask({ status: "in-progress", rawStatus: "Working", title: "Work" }), "working");
  assert.equal(calmColumnForTask({ status: "in-progress", rawStatus: "Verifying", title: "Rev" }), "review");
  assert.equal(calmColumnForTask({ status: "done", rawStatus: "Done", title: "Done" }), "done");

  assert.equal(taskNoteCount({ title: "A", detail: "" }), 0);
  assert.equal(taskNoteCount({ title: "A", detail: "note 1; note 2; note 3" }), 3);

  const split = splitProjectsByOpenWork(
    ["/srv/zeta", "/srv/alpha", "/srv/termfleet"],
    { "/srv/termfleet": 59, "/srv/alpha": 0, "/srv/zeta": 4 },
  );
  assert.deepEqual(split.active, ["/srv/termfleet", "/srv/zeta"]);
  assert.deepEqual(split.other, ["/srv/alpha"]);
});

test("worktree filtering, LANE/MANAGER title cleaning, and non-TermFleet area isolation", () => {
  assert.equal(isWorktreeProjectPath("/srv/termfleet/.worktrees/coach-record"), true);
  assert.equal(isWorktreeProjectPath("/srv/termfleet-parent-flow-20261030-09"), true);
  assert.equal(isWorktreeProjectPath("/srv/termfleet-recovery-live-123"), true);
  assert.equal(isWorktreeProjectPath("/srv/rc-paused-duration-wt"), true);
  assert.equal(isWorktreeProjectPath("/tmp/some-test-repo"), true);
  assert.equal(isWorktreeProjectPath("/srv/termfleet"), false);

  assert.equal(
    cleanTaskTitle("LANE Reliability path; DEPENDS ON S2.67; A later message from Noam must never orphan"),
    "A later message from Noam must never orphan",
  );
  assert.equal(
    cleanTaskTitle("MANAGER AGENT 6/9 — Finished-agent message shows the agent's real answer"),
    "Finished-agent message shows the agent's real answer",
  );

  // Non-TermFleet projects never receive fake TermFleet area tags.
  assert.equal(
    taskAreaForTask({ title: "Improve professional representation on GitHub" }, "/srv/agent-ops"),
    null,
  );
  assert.equal(
    taskAreaForTask({ title: "Recruiter portfolio pass", detail: "noam mobile chat" }, "/srv/bina-ve-ze"),
    null,
  );
  // Incidental 'noam' in detail does not fabricate a Noam owner badge.
  assert.deepEqual(
    taskOwnersForTask({ title: "Recruiter portfolio pass", detail: "noam approved" }),
    [],
  );
});

test("formatCardTitle strips duplicate numbers, softens ALL CAPS, and moves parenthetical/colon tails to overflow", () => {
  const caps = formatCardTitle("1.3 THE DESK NEVER CLAIMS IT ASKED SOMETHING IT DID NOT SHOW (N-9743, N-...");
  assert.equal(caps.headline, "The desk never claims it asked something it did not show");
  assert.equal(caps.overflow, "(N-9743, N-...");

  const dup = formatCardTitle("16.6 16.6 Release gate: fast required checks, slow and flaky tests in a separate");
  assert.equal(dup.headline, "Release gate");
  assert.equal(dup.overflow, "fast required checks, slow and flaky tests in a separate");

  const prio = formatCardTitle("4.4 P0 ONE DOOR FOR TASKS: AGENTS AND THE TIMELINE WRITER GO THROUGH THE DB");
  assert.equal(prio.headline, "One door for tasks");
  assert.equal(prio.overflow, "AGENTS AND THE TIMELINE WRITER GO THROUGH THE DB");

  const hebrew = formatCardTitle("לוח משימות שקט ושמיש");
  assert.equal(hebrew.headline, "לוח משימות שקט ושמיש");
  assert.equal(hebrew.overflow, null);
});

test("projectCategoryFromRoot and groupProjectsByCategory group projects into parent category folders cleanly", () => {
  assert.equal(
    projectCategoryFromRoot("/media/endlessblink/data/my-projects/ai-development/devops/termfleet"),
    "devops",
  );
  assert.equal(
    projectCategoryFromRoot("/media/endlessblink/data/my-projects/ai-development/bots+automation/desk"),
    "bots+automation",
  );
  assert.equal(projectCategoryFromRoot("/home/endlessblink/my-projects/solo"), "כללי");

  const roots = [
    "/repo/devops/termfleet",
    "/repo/bots+automation/desk",
    "/repo/productivity/master-plan",
    "/repo/devops/watchpost",
  ];
  const pins = ["/repo/devops/termfleet"];

  const withPinnedSeparate = groupProjectsByCategory(roots, pins, { separatePinned: true });
  assert.deepEqual(
    withPinnedSeparate.map((g) => ({ id: g.id, roots: g.roots })),
    [
      { id: "__pinned__", roots: ["/repo/devops/termfleet"] },
      { id: "bots+automation", roots: ["/repo/bots+automation/desk"] },
      { id: "devops", roots: ["/repo/devops/watchpost"] },
      { id: "productivity", roots: ["/repo/productivity/master-plan"] },
    ],
  );

  const withoutSeparatePinned = groupProjectsByCategory(roots, pins, { separatePinned: false });
  assert.deepEqual(
    withoutSeparatePinned.map((g) => ({ id: g.id, roots: g.roots })),
    [
      { id: "bots+automation", roots: ["/repo/bots+automation/desk"] },
      { id: "devops", roots: ["/repo/devops/termfleet", "/repo/devops/watchpost"] },
      { id: "productivity", roots: ["/repo/productivity/master-plan"] },
    ],
  );
});
