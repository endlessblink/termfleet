import test from "node:test";
import assert from "node:assert/strict";
import {
  TERMINAL_MAP_NODE_SIZE,
  normalizedTerminalNodeSize,
  terminalNodeForTab,
  normalizeCanvasState,
} from "../src/stores/workspaceCanvasHelpers.ts";

const DEFAULT_CANVAS = {
  nodes: [],
  selectedNodeId: null,
  selectedNodeIds: [],
  viewport: { x: 0, y: 0, zoom: 1 },
};

test("normalizedTerminalNodeSize enforces minimum size and upgrades auto-readable presets", () => {
  assert.deepEqual(
    normalizedTerminalNodeSize({ width: 500, height: 300, userSized: true }),
    TERMINAL_MAP_NODE_SIZE,
  );
  assert.deepEqual(
    normalizedTerminalNodeSize({ width: 1180, height: 560, userSized: false }),
    TERMINAL_MAP_NODE_SIZE,
  );
  assert.deepEqual(
    normalizedTerminalNodeSize({ width: 1400, height: 900, userSized: true }),
    { width: 1400, height: 900 },
  );
});

test("terminalNodeForTab builds a terminal map card with deterministic grid coordinates", () => {
  const node = terminalNodeForTab(
    { id: "tab-1", title: "Shell", activePaneId: "p1", initialCwd: "/srv/app" },
    0,
  );
  assert.equal(node.id, "terminal-map-tab-1");
  assert.equal(node.type, "terminal");
  assert.equal(node.terminalTabId, "tab-1");
  assert.equal(node.linkedTerminalPaneId, "p1");
  assert.equal(node.terminalCwd, "/srv/app");
});

test("normalizeCanvasState drops orphaned/duplicate terminal cards and creates missing ones", () => {
  const tabs = [
    { id: "tab-1", title: "One", activePaneId: "p1", terminals: [{ id: "pty-1", paneId: "p1" }] },
    { id: "tab-2", title: "Two", activePaneId: "p2", terminals: [{ id: "pty-2", paneId: "p2" }] },
  ];
  const state = {
    nodes: [
      { id: "terminal-map-tab-1", type: "terminal", title: "One", x: 10, y: 10, width: 100, height: 100, terminalTabId: "tab-1" },
      { id: "terminal-map-tab-1-dup", type: "terminal", title: "Dup", x: 20, y: 20, width: 100, height: 100, terminalTabId: "tab-1" },
      { id: "terminal-map-orphan", type: "terminal", title: "Gone", x: 30, y: 30, width: 100, height: 100, terminalTabId: "tab-missing" },
      { id: "note-1", type: "note", title: "Note", x: 40, y: 40, width: 50, height: 50 },
    ],
    selectedNodeId: "terminal-map-orphan",
    selectedNodeIds: ["terminal-map-orphan"],
    viewport: { x: 12, y: 34, zoom: 1.2 },
  };
  const next = normalizeCanvasState(state, tabs, DEFAULT_CANVAS, "http://127.0.0.1:5173");
  assert.deepEqual(
    next.nodes.map((n) => n.id),
    ["terminal-map-tab-1", "note-1", "terminal-map-tab-2"],
  );
  assert.equal(next.nodes[0].width, TERMINAL_MAP_NODE_SIZE.width);
  assert.equal(next.nodes[0].terminalPtyId, "pty-1");
  assert.equal(next.nodes[1].width, 220);
  assert.equal(next.selectedNodeId, "terminal-map-tab-1");
});
