import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_RECENTLY_CLOSED_ITEMS,
  pushRecentlyClosed,
  applyRecoveryTransfers,
} from "../src/stores/workspaceRecoveryHelpers.ts";

test("pushRecentlyClosed deduplicates by tab id and caps at MAX_RECENTLY_CLOSED_ITEMS", () => {
  let items = [];
  for (let i = 0; i < 12; i += 1) {
    items = pushRecentlyClosed(items, { kind: "terminal", tab: { id: `t${i}` } });
  }
  assert.equal(items.length, MAX_RECENTLY_CLOSED_ITEMS);
  assert.equal(items[0].tab.id, "t11");
  items = pushRecentlyClosed(items, { kind: "terminal", tab: { id: "t5" } });
  assert.equal(items[0].tab.id, "t5");
  assert.equal(items.filter((x) => x.tab.id === "t5").length, 1);
});

test("applyRecoveryTransfers moves provider session to target tab and puts fresh shell in source tab", () => {
  const tabs = [
    {
      id: "tab-src",
      activePaneId: "pane-src",
      splitLayout: { id: "pane-src", type: "terminal" },
      terminals: [{ id: "term-src", paneId: "pane-src", agentProvider: "codex" }],
    },
    {
      id: "tab-dst",
      activePaneId: "pane-dst",
      splitLayout: { id: "pane-dst", type: "terminal" },
      terminals: [{ id: "term-dst", paneId: "pane-dst", agentProvider: "shell" }],
    },
  ];
  const next = applyRecoveryTransfers(tabs, [
    {
      sourceTabId: "tab-src",
      targetTabId: "tab-dst",
      sourceTerminalId: "term-src",
      replacementTerminalId: "term-new",
      sourcePaneId: "pane-src",
      targetPaneId: "pane-dst",
      provider: "codex",
      providerSessionId: "prov-123",
    },
  ]);
  assert.equal(next[0].terminals[0].id, "term-new");
  assert.equal(next[0].terminals[0].agentProvider, "shell");
  assert.equal(next[1].terminals[0].id, "term-src");
  assert.equal(next[1].terminals[0].providerSessionId, "prov-123");
  assert.equal(next[1].activePaneId, "pane-src");
});
