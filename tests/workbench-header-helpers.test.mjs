import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeCommand,
  COMMAND_SCOPES,
  actionMatches,
} from "../src/components/workbenchHeaderHelpers.ts";

const sampleActions = [
  {
    id: "open-map",
    label: "Open operations map",
    detail: "Switch to canvas",
    keywords: ["canvas", "map"],
    scope: "actions",
    run: () => {},
  },
  {
    id: "session-1",
    label: "TermFleet Main",
    detail: "/repo/termfleet",
    keywords: ["codex", "termfleet"],
    scope: "sessions",
    run: () => {},
  },
  {
    id: "file-1",
    label: "workspace.ts",
    detail: "src/stores/workspace.ts",
    keywords: ["store"],
    scope: "files",
    run: () => {},
  },
];

test("normalizeCommand trims, lowercases, and collapses whitespace", () => {
  assert.equal(normalizeCommand("  Open   MAP\tNow "), "open map now");
});

test("actionMatches returns true on empty query and matches label/detail/keywords", () => {
  assert.equal(actionMatches(sampleActions[0], ""), true);
  assert.equal(actionMatches(sampleActions[0], "canvas"), true);
  assert.equal(actionMatches(sampleActions[0], "termfleet"), false);
});

test("actionMatches respects explicit scope prefixes", () => {
  assert.equal(COMMAND_SCOPES.length, 5);
  assert.equal(actionMatches(sampleActions[1], "sessions:termfleet"), true);
  assert.equal(actionMatches(sampleActions[0], "sessions:open"), false);
  assert.equal(actionMatches(sampleActions[2], "files:"), true);
  assert.equal(actionMatches(sampleActions[1], "files:"), false);
});
