import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  availableTaskPickerFacets,
  buildTaskPickerItems,
  DEFAULT_TASK_PICKER_FILTERS,
  filterTaskPickerItems,
  groupTaskPickerItems,
} from "../src/lib/taskBindingPickerModel.ts";

const SAMPLE_TASKS = [
  {
    id: "S2-133",
    title: "Redesign Bind MASTER_PLAN task modal (CanvasNodeTaskBindingModal.tsx): fix broken row overlap",
    status: "todo",
    rawStatus: "Planned",
    priority: "P1",
  },
  {
    id: "S2-99",
    title: "TASK P0: FIX DEAD TERMINAL CARD CRASH ON MAP — Progress: long note here",
    status: "todo",
    rawStatus: "Planned",
    priority: "P0",
  },
  {
    id: "S2-48",
    title: "QUIET REDESIGN 6/8 — Task board screen",
    status: "done",
    rawStatus: "Done",
    priority: "P1",
  },
  {
    id: "S2-122",
    title: "TF-230 Dead terminal cards on map",
    status: "in-progress",
    rawStatus: "Working",
    priority: "P1",
  },
  {
    id: "S3-1",
    title: "Opened only after Slice 2 passes",
    status: "todo",
    rawStatus: "Planned",
    priority: "P2",
  },
  {
    id: "T-9",
    title: "Misc cleanup without explicit priority",
    status: "todo",
    rawStatus: "Planned",
  },
];

test("buildTaskPickerItems formats readable headlines, priority, area, and kind", () => {
  const items = buildTaskPickerItems(SAMPLE_TASKS, "S2-122", "/projects/termfleet");
  const p0 = items.find((i) => i.task.id === "S2-99");
  assert.ok(p0);
  assert.equal(p0.priority, "P0");
  assert.equal(p0.bucket, "P0");
  assert.equal(p0.area, "term");
  assert.equal(p0.kind, "bug");
  assert.ok(!p0.headline.includes("Progress:"), "headline strips Progress note");
  assert.ok(!/^TASK P0:/.test(p0.headline), "headline strips TASK P0 prefix");
  assert.ok(/[a-z]/.test(p0.headline), "ALL CAPS headline softened to sentence case");

  const done = items.find((i) => i.task.id === "S2-48");
  assert.equal(done?.bucket, "done", "Done tasks always go to done bucket even with P1");

  const bound = items.find((i) => i.task.id === "S2-122");
  assert.equal(bound?.isBound, true);
});

test("buildTaskPickerItems omits TermFleet-specific area tags for other projects", () => {
  const items = buildTaskPickerItems(SAMPLE_TASKS, null, "/projects/other-app");
  assert.ok(items.every((i) => i.area === null));
});

test("groupTaskPickerItems orders P0 -> P1 -> P2 -> other -> done and pins bound task first", () => {
  const items = buildTaskPickerItems(SAMPLE_TASKS, "S2-122", "/projects/termfleet");
  const groups = groupTaskPickerItems(items);
  assert.deepEqual(
    groups.map((g) => g.id),
    ["P0", "P1", "P2", "other", "done"],
  );
  const p1 = groups.find((g) => g.id === "P1");
  assert.deepEqual(
    p1?.items.map((i) => i.task.id),
    ["S2-122", "S2-133"],
    "Bound task pins first in its priority group",
  );
});

test("filterTaskPickerItems filters by openOnly, priority, area, and kind", () => {
  const items = buildTaskPickerItems(SAMPLE_TASKS, null, "/projects/termfleet");

  const openOnly = filterTaskPickerItems(items, {
    ...DEFAULT_TASK_PICKER_FILTERS,
    openOnly: true,
  });
  assert.equal(openOnly.some((i) => i.task.status === "done"), false);
  assert.equal(openOnly.length, 5);

  const p1Bugs = filterTaskPickerItems(items, {
    ...DEFAULT_TASK_PICKER_FILTERS,
    priority: "P1",
    kind: "bug",
  });
  assert.deepEqual(
    p1Bugs.map((i) => i.task.id),
    ["S2-133"],
  );

  const termArea = filterTaskPickerItems(items, {
    ...DEFAULT_TASK_PICKER_FILTERS,
    area: "term",
    openOnly: true,
  });
  assert.deepEqual(
    termArea.map((i) => i.task.id).sort(),
    ["S2-122", "S2-99"],
  );
});

test("availableTaskPickerFacets reports present priorities, areas, kinds, and open/done counts", () => {
  const items = buildTaskPickerItems(SAMPLE_TASKS, null, "/projects/termfleet");
  const facets = availableTaskPickerFacets(items);
  assert.deepEqual(facets.priorities, ["P0", "P1", "P2"]);
  assert.equal(facets.openCount, 5);
  assert.equal(facets.doneCount, 1);
  assert.ok(facets.areas.includes("term"));
  assert.ok(facets.kinds.includes("bug"));
});

test("magicCanvasStyles prevents taskPicker title overlap under status pills", () => {
  const cssSrc = fs.readFileSync(
    new URL("../src/components/magicCanvasStyles.ts", import.meta.url),
    "utf8",
  );
  const titleBlock = cssSrc.slice(
    cssSrc.indexOf("taskPickerTaskTitle:"),
    cssSrc.indexOf("taskPickerTaskMeta:"),
  );
  assert.match(titleBlock, /display:\s*"block"/);
  assert.match(titleBlock, /overflow:\s*"hidden"/);
  assert.match(titleBlock, /textOverflow:\s*"ellipsis"/);
});
