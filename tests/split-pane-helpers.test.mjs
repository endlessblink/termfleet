import test from "node:test";
import assert from "node:assert/strict";
import {
  STATUS_LABELS,
  mapTaskLineupToSplitRows,
} from "../src/components/splitPaneHelpers.ts";

test("STATUS_LABELS covers every terminal runtime status", () => {
  assert.deepEqual(Object.keys(STATUS_LABELS).sort(), [
    "exited",
    "failed",
    "reconnected",
    "running",
    "stale",
    "starting",
  ]);
});

test("mapTaskLineupToSplitRows returns empty array for empty/undefined lineup", () => {
  assert.deepEqual(mapTaskLineupToSplitRows(undefined), []);
  assert.deepEqual(mapTaskLineupToSplitRows([]), []);
});

test("mapTaskLineupToSplitRows maps statuses and next labels cleanly", () => {
  const rows = mapTaskLineupToSplitRows([
    { id: "1", content: "Done step", status: "completed", source: "summary", updatedAt: 0 },
    { id: "2", content: "Active step", status: "in_progress", source: "summary", updatedAt: 0 },
    { id: "3", content: "Dropped", status: "cancelled", source: "summary", updatedAt: 0 },
    { id: "4", content: "Later", status: "pending", source: "summary", updatedAt: 0 },
  ]);
  assert.deepEqual(
    rows.map((r) => [r.id, r.state]),
    [
      ["1", "Done"],
      ["2", "Working"],
      ["3", "Cancelled"],
      ["4", "Not done"],
    ],
  );
});
