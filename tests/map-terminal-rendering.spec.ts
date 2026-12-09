import { expect, test } from "@playwright/test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { snapshotGoal } from "../src/components/CockpitSnapshotProbe";

test("snapshot keeps a specific pane-owned plan explanation as Goal", () => {
  expect(snapshotGoal({
    paneId: "plan-pane",
    kind: "agent",
    context: "",
    contextSource: "missing",
    statusSummaryGoal: "We’re ensuring every future Meta lead reaches the CRM and both email inboxes",
    statusSummaryGoalSource: "plan-explanation",
  } as never)).toBe(
    "We’re ensuring every future Meta lead reaches the CRM and both email inboxes",
  );
});

test("snapshot still rejects truncated plan explanations", () => {
  expect(snapshotGoal({
    paneId: "plan-pane",
    kind: "agent",
    context: "",
    contextSource: "missing",
    statusSummaryGoal: "We’re ensuring every future Meta lead reaches the CRM, then",
    statusSummaryGoalSource: "plan-explanation",
  } as never)).toBe("");
});

test("desktop map connect mounts the existing terminal before recovery completes", () => {
  const source = mapSource();
  const mountIndex = source.indexOf("setConnectedTerminalId(targetTerminalId);");
  const recoveryIndex = source.indexOf("if (canReconnectSavedAgent) {");
  expect(mountIndex).toBeGreaterThan(-1);
  expect(recoveryIndex).toBeGreaterThan(mountIndex);
  expect(source).not.toContain("if (!canReconnectSavedAgent) {");
});

// Source-shape assertions below assert on code SHAPE, not line wrapping: a
// prettier pass that rewraps untouched code must not turn them red. Collapsing
// whitespace runs on both sides keeps the assertion meaningful (identifiers,
// order, and punctuation still have to match).
const codeShape = (text: string | undefined) =>
  (text ?? "")
    .replace(/\s+/g, " ")
    .replace(/ ?([(){}\[\],;:?=<>&|!+*/`.]) ?/g, "$1")
    .replace(/,([)\]}])/g, "$1");

// The map, workspace store and terminal canvas were split into several files on
// 29 Nov 2026 (S2.113). Source checks read the whole family so they follow the
// code to its new home instead of going red on a move.
const readFamily = (files: string[]) =>
  files.map((file) => readFileSync(file, "utf8")).join("\n");
const mapSource = () => readFamily([
  "src/components/MagicCanvas.tsx",
  "src/components/CanvasNodeView.tsx",
  "src/components/CanvasNodeShellParts.tsx",
  "src/components/CanvasNodeHeaderActions.tsx",
  "src/components/CanvasNodeAgentCockpit.tsx",
  "src/components/magicCanvasStyles.ts",
]);
const workspaceSource = () => readFamily(["src/stores/workspace.ts", "src/stores/workspaceCanvasHelpers.ts"]);
const sidebarSource = () => readFamily([
  "src/components/WorkbenchSidebar.tsx",
  "src/components/WorkbenchSidebarSessions.tsx",
  "src/components/WorkbenchSidebarMap.tsx",
  "src/components/WorkbenchSidebarMapUtilities.tsx",
]);

test.use({
  viewport: { width: 1280, height: 720 },
  launchOptions: {
    executablePath: "/usr/bin/chromium",
    args: ["--disable-crash-reporter", "--disable-crashpad", "--disable-gpu"],
  },
});

test("an active Workstream Quest is revealed when hovering its live map card", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("termfleet.gamification.v6", JSON.stringify({
      version: 6, events: [], ignoredEventIds: [], maxActiveWorkstreams: 0,
      baselineActiveWorkstreams: 0, parallelWorkstreamStartedAt: Date.now(),
      parallelWorkstreamSeconds: 0, parallelBestSeconds: 0,
      activeQuestId: "parallel-work", questAcceptedAt: Date.now(),
      initializedAt: Date.now(), updatedAt: Date.now(),
    }));
  });
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.evaluate(() => {
    const store = window.__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    const tabId = "quest-map-tab";
    const nodeId = "quest-map-node";
    store.setState({
      ...state,
      tabs: [{
        id: tabId,
        title: "Quest map terminal",
        emoji: "[]",
        color: "#7aa2f7",
        groupId: null,
        initialCwd: "/tmp/quest-map-terminal",
        terminals: [{ id: "quest-map-pty", paneId: "quest-map-pane", cols: 80, rows: 24, status: "running" }],
        splitLayout: { id: "quest-map-pane", type: "terminal" },
        activePaneId: "quest-map-pane",
      }],
      activeTabId: tabId,
      activeTerminalId: "quest-map-pty",
      workspaceUiState: { ...state.workspaceUiState, workspaceMode: "canvas", primarySidebarPanel: "map" },
      canvasState: {
        nodes: [{ id: nodeId, type: "terminal", title: "Quest map terminal", x: 120, y: 120, width: 820, height: 460, terminalTabId: tabId }],
        selectedNodeId: nodeId,
        selectedNodeIds: [nodeId],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  // An open terminal sitting idle at its prompt is not "busy": the operator saw
  // idle cards outlined, plus a "Current quest" line pushed into every card.
  await expect(page.locator('.workspace-sidebar-row[data-quest-visible="false"]')).not.toHaveCount(0);
  await expect(page.locator('.workspace-sidebar-row[data-quest-visible="true"]')).toHaveCount(0);
  await expect(page.locator('.workspace-sidebar-row[data-quest-active="true"]')).toHaveCount(0);
  await page.evaluate(() => {
    const store = window.__termfleetWorkspaceStore!;
    const state = store.getState();
    store.setState({
      ...state,
      tabs: state.tabs.map((tab) => ({ ...tab, terminals: tab.terminals.map((terminal) => ({ ...terminal, statusSummary: { task: "Build", path: "/tmp", now: "Working", status: "working", updatedAt: Date.now() } })) })),
    });
  });
  const questCard = page.locator('.workspace-sidebar-row[data-quest-visible="true"]');
  await expect(questCard).toHaveCount(1);
  await questCard.hover();
  await expect(page.getByText(/Current quest:/)).toHaveCount(0);
  await expect(page.getByTestId("map-node-quest-preview")).toHaveCount(0);
});

test("the active quest orbit stays inside its map terminal card", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem("termfleet.gamification.v6", JSON.stringify({
      version: 6, events: [], ignoredEventIds: [], maxActiveWorkstreams: 3,
      baselineActiveWorkstreams: 3, parallelWorkstreamStartedAt: Date.now(),
      parallelWorkstreamSeconds: 0, parallelBestSeconds: 0,
      activeQuestId: "parallel-work", questAcceptedAt: Date.now(),
      initializedAt: Date.now(), updatedAt: Date.now(),
    }));
  });
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.evaluate(() => {
    const store = window.__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    const tabId = "contained-quest-map-tab";
    const paneId = "contained-quest-map-pane";
    store.setState({
      ...state,
      tabs: [{
        id: tabId, title: "Contained quest map terminal", emoji: "[]", color: "#7aa2f7", groupId: null,
        initialCwd: "/tmp/contained-quest-map-terminal",
        terminals: [0, 1, 2].map((index) => ({ id: `contained-quest-pty-${index}`, paneId: `${paneId}-${index}`, cols: 80, rows: 24, status: "running", statusSummary: { task: "Build", path: "/tmp", now: "Working", status: "working", updatedAt: Date.now() } })),
        splitLayout: { id: `${paneId}-0`, type: "terminal" }, activePaneId: `${paneId}-0`,
      }],
      activeTabId: tabId, activeTerminalId: "contained-quest-pty-0",
      workspaceUiState: { ...state.workspaceUiState, workspaceMode: "canvas", primarySidebarPanel: "map" },
      canvasState: { nodes: [{ id: "contained-quest-map-node", type: "terminal", title: "Contained quest map terminal", x: 120, y: 120, width: 820, height: 460, terminalTabId: tabId }], selectedNodeId: "contained-quest-map-node", selectedNodeIds: ["contained-quest-map-node"], viewport: { x: 0, y: 0, zoom: 1 } },
    });
  });
  const questCard = page.locator('.workspace-sidebar-row[data-quest-active="true"]');
  await expect(questCard).toHaveCount(1);
  await expect(questCard).toHaveCSS("overflow", "hidden");
  await expect(questCard.evaluate((element) => getComputedStyle(element, "::after").animationName)).resolves.toBe("termfleet-map-quest-pulse");
  const terminalShell = page.locator('.terminal-block-shell[data-quest-active="true"]');
  await expect(terminalShell).toHaveCount(1);
  await expect(terminalShell).toHaveCSS("overflow", "hidden");
  await expect(terminalShell.evaluate((element) => getComputedStyle(element, "::before").animationName)).resolves.toBe("termfleet-terminal-quest-pulse");
  // TF-015: a looping animation over a live pane forces a full software repaint
  // every frame. The glow must settle after a few pulses, never loop forever.
  await expect(questCard.evaluate((element) => getComputedStyle(element, "::after").animationIterationCount)).resolves.toBe("3");
  await expect(terminalShell.evaluate((element) => getComputedStyle(element, "::before").animationIterationCount)).resolves.toBe("3");
  await page.screenshot({ path: testInfo.outputPath("quest-halo-start.png"), fullPage: false });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: testInfo.outputPath("quest-halo-midpoint.png"), fullPage: false });
});

async function seedMapViewportScenario(
  page: import("@playwright/test").Page,
  viewport: { x: number; y: number; zoom: number },
) {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.evaluate((scenarioViewport) => {
    const store = window.__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    const tabId = "viewport-preservation-tab";
    const nodeId = "viewport-preservation-node";
    store.setState({
      ...state,
      tabs: [{
        id: tabId,
        title: "Viewport preservation test",
        emoji: "[]",
        color: "#7aa2f7",
        groupId: null,
        initialCwd: "/tmp/viewport-preservation",
        terminals: [{ id: "viewport-preservation-pty", paneId: "viewport-preservation-pane", cols: 80, rows: 24, status: "running" }],
        splitLayout: { id: "viewport-preservation-pane", type: "terminal" },
        activePaneId: "viewport-preservation-pane",
      }],
      activeTabId: tabId,
      activeTerminalId: "viewport-preservation-pty",
      workspaceUiState: { ...state.workspaceUiState, workspaceMode: "canvas", primarySidebarPanel: "map" },
      canvasState: {
        nodes: [{ id: nodeId, type: "terminal", title: "Viewport preservation test", x: 120, y: 120, width: 820, height: 460, terminalTabId: tabId }],
        selectedNodeId: nodeId,
        selectedNodeIds: [nodeId],
        viewport: scenarioViewport,
      },
    });
  }, viewport);
  await page.waitForTimeout(500);
  // Let the one-time initial fit settle, then model the operator's later pan/zoom.
  await page.evaluate((scenarioViewport) => {
    const store = window.__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    store.setState({
      ...state,
      canvasState: { ...state.canvasState, viewport: scenarioViewport },
    });
  }, viewport);
  await page.waitForTimeout(150);
}

async function addTerminalAndReadViewport(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const store = window.__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    store.getState().addTab({
      title: "Created on map",
      initialCwd: "/tmp/viewport-preservation",
      groupId: null,
    });
    return store.getState().canvasState.viewport;
  });
}

test("creating a map terminal preserves a panned viewport", async ({ page }) => {
  const before = { x: -420, y: -260, zoom: 1 };
  await seedMapViewportScenario(page, before);
  await addTerminalAndReadViewport(page);
  await expect.poll(() => page.evaluate(() => window.__termfleetWorkspaceStore?.getState().canvasState.viewport)).toEqual(before);
});

test("creating a map terminal preserves a zoomed-out viewport", async ({ page }) => {
  const before = { x: 310, y: 180, zoom: 0.55 };
  await seedMapViewportScenario(page, before);
  await addTerminalAndReadViewport(page);
  await expect.poll(() => page.evaluate(() => window.__termfleetWorkspaceStore?.getState().canvasState.viewport)).toEqual(before);
});

test("creating several map terminals does not repeatedly recenter the map", async ({ page }) => {
  const before = { x: -780, y: 240, zoom: 0.82 };
  await seedMapViewportScenario(page, before);
  await page.evaluate(() => {
    const store = window.__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const add = store.getState().addTab;
    add({ title: "Created one", initialCwd: "/tmp/viewport-preservation", groupId: null });
    add({ title: "Created two", initialCwd: "/tmp/viewport-preservation", groupId: null });
    add({ title: "Created three", initialCwd: "/tmp/viewport-preservation", groupId: null });
  });
  await expect.poll(() => page.evaluate(() => window.__termfleetWorkspaceStore?.getState().canvasState.viewport)).toEqual(before);
});

test("restored map cards keep the exact saved pane id when the live terminal is temporarily unresolved", () => {
  const source = mapSource();
  const normalized = codeShape(source);

  // The saved link and the `recovered-pane-` spelling still win; a single-pane tab's
  // recorded layout pane comes before the raw card id (Ctrl+Z restore, TF-044 follow-up).
  expect(normalized).toContain(
    "const exactNodePaneId=node.linkedTerminalPaneId??(restoredNodePaneId!==node.id?restoredNodePaneId:undefined)??singleLayoutPaneId??node.id;",
  );
  expect(normalized).toContain("const terminalPaneId=linkedTerminal?.paneId??exactNodePaneId;");
});

test("creating a map terminal keeps the selected map spot instead of fitting the new card", async ({ page }) => {
  const before = { x: 96, y: -144, zoom: 1.15 };
  await seedMapViewportScenario(page, before);
  await addTerminalAndReadViewport(page);
  await expect.poll(() => page.evaluate(() => {
    const viewport = window.__termfleetWorkspaceStore?.getState().canvasState.viewport;
    return viewport ? { x: viewport.x, y: viewport.y, zoom: viewport.zoom } : null;
  })).toEqual(before);
});

test("map terminal menu visibly offers the exact Codex reconnect command", async ({ page }) => {
  await page.addInitScript(() => {
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      invoke: async (command: string) =>
        command === "agent_status_read_sidecar"
          ? JSON.stringify({ provider: "codex", sessionId: "visual-codex-session" })
          : null,
    };
  });

  await page.goto("http://127.0.0.1:5177/");
  await page.evaluate(() => {
    const store = window.__termfleetWorkspaceStore;
    const state = store.getState();
    const tabId = "visual-reconnect-tab";
    const paneId = "visual-reconnect-pane";
    const ptyId = "visual-reconnect-pty";
    store.setState({
      ...state,
      tabs: [{
        id: tabId,
        title: "Visual reconnect session",
        groupId: null,
        initialCwd: "/tmp/termfleet-visual-reconnect",
        terminals: [{ id: ptyId, paneId, cols: 80, rows: 24, status: "running" }],
        splitLayout: { id: paneId, type: "terminal" },
        activePaneId: paneId,
        workstream: { kind: "agent", provider: "codex", status: "running", phase: "active", createdAt: Date.now() },
      }],
      activeTabId: tabId,
      activeTerminalId: ptyId,
      workspaceUiState: { ...state.workspaceUiState, workspaceMode: "canvas", primarySidebarPanel: "map" },
      canvasState: {
        nodes: [{ id: "visual-reconnect-node", type: "terminal", title: "Visual reconnect session", x: 80, y: 80, width: 820, height: 460, terminalTabId: tabId, terminalPtyId: ptyId }],
        selectedNodeId: "visual-reconnect-node",
        selectedNodeIds: ["visual-reconnect-node"],
         viewport: { x: 0, y: 0, zoom: 0.75 },
      },
    });
  });
  await page.setViewportSize({ width: 1600, height: 900 });
  await expect(page.getByTestId("canvas-terminal-node-header")).toBeVisible();
  await page.waitForTimeout(750);
  await page.mouse.click(900, 450, { button: "right" });

  const menu = page.getByRole("menu", { name: "Terminal label color" });
  await expect(menu).toBeVisible({ timeout: 10_000 });
  await expect(menu).toContainText("Reconnect this chat");
  await expect(menu).toContainText("Copy exact codex command");
  await expect(menu).toContainText("Paste it into a terminal to reopen this chat");

  await page.evaluate(() => {
    window.__termfleetCopied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => window.__termfleetCopied.push(text) },
    });
  });
  await page.getByRole("menuitem", { name: "Copy exact codex reconnect command" }).click();
  await expect.poll(() => page.evaluate(() => window.__termfleetCopied)).toEqual([
    "codex resume visual-codex-session",
  ]);
});

test("live map terminal overlay follows viewport translation when a new terminal is fitted", () => {
  const source = mapSource();
  const overlayEffect = source.match(
    /useEffect\(\(\) => \{[\s\S]*?termfleet-map-terminal-overlay-sync[\s\S]*?\n  \}, \[[\s\S]*?viewportX,[\s\S]*?viewportY,[\s\S]*?\]\);/,
  )?.[0] ?? "";

  expect(overlayEffect).toContain("viewportX");
  expect(overlayEffect).toContain("viewportY");
});

test("live map terminal overlay stays aligned with its card after recentering", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.evaluate(() => {
    const store = window.__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    const tabId = "overlay-viewport-tab";
    const nodeId = "overlay-viewport-node";
    store.setState({
      ...state,
      tabs: [{
        id: tabId,
        title: "Overlay viewport test",
        emoji: "[]",
        color: "#7aa2f7",
        groupId: null,
        initialCwd: "/tmp/overlay-viewport-test",
        terminals: [{ id: "overlay-viewport-pty", paneId: "overlay-viewport-pane", cols: 80, rows: 24, status: "running" }],
        splitLayout: { id: "overlay-viewport-pane", type: "terminal" },
        activePaneId: "overlay-viewport-pane",
      }],
      activeTabId: tabId,
      workspaceUiState: { ...state.workspaceUiState, workspaceMode: "canvas", primarySidebarPanel: "map" },
      canvasState: {
        nodes: [{ id: nodeId, type: "terminal", title: "Overlay viewport test", x: 120, y: 120, width: 820, height: 460, terminalTabId: tabId }],
        selectedNodeId: nodeId,
        selectedNodeIds: [nodeId],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  const overlay = page.getByTestId("canvas-terminal-live-overlay");
  await expect(overlay).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => {
    const store = window.__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    store.setState({
      ...state,
      canvasState: { ...state.canvasState, viewport: { x: 180, y: 70, zoom: 1 } },
    });
  });
  await expect.poll(async () => {
    return page.evaluate(() => {
      const overlay = document.querySelector<HTMLElement>("[data-testid=canvas-terminal-live-overlay]");
      const body = document.querySelector<HTMLElement>("[data-testid=canvas-terminal-task-content]");
      if (!overlay || !body) return null;
      const overlayRect = overlay.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      return {
        left: Math.round(overlayRect.left - bodyRect.left),
        top: Math.round(overlayRect.top - bodyRect.top),
      };
    });
  }).toEqual({ left: 0, top: 0 });
});

test("selected live map terminals preserve alternate-screen projection without clipping overscale", () => {
  const source = mapSource();
  const liveTerminalBlock = source.match(
    /<TerminalComponent[\s\S]*?onSnapshot=\{\(snapshot\) => onTerminalSnapshot\(node\.id, snapshot\)\}[\s\S]*?\/>/,
  );

  expect(liveTerminalBlock?.[0]).toContain("standalone");
    expect(liveTerminalBlock?.[0]).toContain("runtimeActive={selected || connectionActive}");
  expect(liveTerminalBlock?.[0]).toContain("mapProjection");
  expect(liveTerminalBlock?.[0]).not.toContain("mapProjection={false}");
  expect(liveTerminalBlock?.[0]).not.toContain("projectionMinScale");
});

test("selected live map terminal renders through non-transformed overlay, not activation card", () => {
  const source = mapSource();

  expect(source).toContain("const shouldUseNativeSplitForInteraction = false;");
  expect(source).toContain(
    "terminal cards must not degrade into split-pane activation cards",
  );
  expect(source).toContain('data-testid="canvas-terminal-overlay-layer"');
  expect(source).toContain('data-testid="canvas-terminal-live-overlay"');
  expect(source).toContain('data-testid="canvas-terminal-overlay-placeholder"');
  expect(source).toContain(
    'window.dispatchEvent(new Event("termfleet-map-terminal-overlay-sync"));',
  );
  expect(codeShape(source)).toContain(
    codeShape(
      "renderScale={shouldOverlayTerminal ? 1 : mapTerminalRenderScaleForZoom(zoom)}",
    ),
  );
  expect(source).not.toContain(
    "const shouldUseNativeSplitForInteraction = isDesktopNativeRuntime",
  );
});

test("map reattachment never borrows another pane's live PTY", () => {
  const source = mapSource();
  const linkedTerminalBlock = source.match(
    /const linkedTerminal =[\s\S]*?const liveTerminalRoot =/,
  )?.[0];

  expect(codeShape(linkedTerminalBlock)).toContain(
    codeShape("terminal.id === node.terminalPtyId"),
  );
  expect(codeShape(linkedTerminalBlock)).toContain(
    codeShape("terminal.paneId === node.id"),
  );
  expect(codeShape(linkedTerminalBlock)).not.toContain(
    codeShape("terminal.paneId === linkedTab.activePaneId"),
  );
  expect(codeShape(linkedTerminalBlock)).not.toContain(
    codeShape("linkedTab?.terminals[0]"),
  );
});

test("map Canvas2D terminals do not also mount the xterm renderer or per-pane status poller", () => {
  const terminal = readFileSync("src/components/Terminal.tsx", "utf8");
  const magicCanvas = mapSource();

  expect(terminal).toContain("if (canvasMode) return;");
  expect(terminal).toContain("if (standalone) return;");
  expect(terminal).not.toContain(
    "if (canvasMode || !containerRef.current) return;",
  );
  expect(magicCanvas).not.toContain("summarizeAgentStatus({");
  expect(magicCanvas).not.toContain("const statusEndpointConfigured");
});

test("agent status polling persists the pane-owned summary for split headers", () => {
  const terminal = readFileSync("src/components/Terminal.tsx", "utf8");
  const agentUpdate = terminal.match(
    /if \(latestTab\.workstream\?\.kind === \"agent\"\) \{[\s\S]*?latestStore\.updateTab\(tabId, \{[\s\S]*?workstream:/,
  )?.[0] ?? "";

  expect(agentUpdate).toContain("terminals: latestTab.terminals.map");
  expect(agentUpdate).toContain("statusSummary: projectedSummary");
  expect(agentUpdate).toContain("statusSummarySource: result.source");
});

test("the cockpit goal matrix audits every active pane and rejects project goals", () => {
  const matrix = readFileSync("scripts/verify-cockpit-goal-matrix.mjs", "utf8");

  expect(matrix).toContain('scope: "all-active-terminals"');
  expect(matrix).toContain('"termfleet-cockpit-snapshot.json"');
  expect(matrix).toContain('"project-wide-goal"');
  expect(matrix).toContain('entry && typeof entry === "object"');
  expect(matrix).toContain("malformed-terminal-record");
  expect(matrix).toContain("const target = terminals");
  expect(matrix).toContain("missing-pane-identity");
  expect(matrix).toContain("Audit");
  expect(matrix).toContain("missing-or-generic-task");
  expect(matrix).toContain("missing-now");
  expect(matrix).toContain("stale-pane-evidence");
  expect(matrix).toContain("sure-gate-requires-high-confidence");
  expect(matrix).toContain("statusSummaryConfidence");
  expect(matrix).not.toContain("return !neutralTask.test(task)");
  expect(matrix).toContain("goal-too-short-for-about-what");
  expect(matrix).toContain('"shell-role"');
  expect(matrix).toContain("invalid-shell-role-goal");
  expect(matrix).toContain("The snapshot is the rendered cockpit surface");
  expect(matrix).not.toContain("latestTraceByPane.get(entry.paneId)");
  expect(matrix).not.toContain('.includes("/devops/termfleet")');
});

test("the completion hook blocks false cockpit completion claims", () => {
  const hook = readFileSync("scripts/termfleet-cockpit-completion-hook.mjs", "utf8");
  expect(hook).toContain('event !== "Stop"');
  expect(hook).toContain("COCKPIT GATE FAILED");
  expect(hook).toContain("Do not claim this fix is complete");
  expect(hook).toContain("verify-cockpit-goal-matrix.mjs");
});

test("goal approval is denied until every cockpit pane passes fresh evidence checks", () => {
  const hook = readFileSync("scripts/termfleet-goal-approval-hook.mjs", "utf8");

  expect(hook).toContain('toolName !== "update_goal"');
  expect(hook).toContain('status !== "complete"');
  expect(hook).toContain('hookEventName: "PreToolUse"');
  expect(hook).toContain('permissionDecision: "deny"');
  expect(hook).toContain('permissionDecision: "deny"');
  expect(hook).toContain("fresh, pane-owned Task, Goal, and Now evidence");
  expect(hook).toContain("updatedAt");
  expect(hook).toContain("approval hook input is unavailable");
  expect(hook).toContain("approval hook input is not valid JSON");
  expect(hook).toContain("updatedAt > now + 5_000");
  expect(hook).toContain("verify-cockpit-goal-matrix.mjs");
});

test("goal approval hook denies a pane with no captured goal and allows a valid fresh pane", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "termfleet-goal-hook-"));
  const snapshotPath = path.join(root, "termfleet-cockpit-snapshot.json");
  const artifactPath = path.join(root, "cockpit-goal-matrix.json");
  const hookPath = path.resolve("scripts/termfleet-goal-approval-hook.mjs");
  const run = (snapshot: object, input = JSON.stringify({ tool_name: "update_goal", tool_input: { status: "complete" } })) => {
    writeFileSync(snapshotPath, JSON.stringify(snapshot));
    try {
      return execFileSync(process.execPath, [hookPath], {
        input,
        env: {
          ...process.env,
          TERMFLEET_COCKPIT_SNAPSHOT_PATH: snapshotPath,
          TERMFLEET_GOAL_MATRIX_ARTIFACT: artifactPath,
        },
        encoding: "utf8",
      });
    } catch (error) {
      return (error as { stdout?: string }).stdout ?? "";
    }
  };

  try {
    const denied = run({
      updatedAt: Date.now(),
      terminals: [{ paneId: "pane-missing-goal", task: "Checking the completion gate", context: "", now: "Running verification", contextSource: "missing", statusSummaryGoalSource: "missing" }],
    });
    expect(denied).toContain('"permissionDecision":"deny"');

    const stale = run({
      updatedAt: Date.now() - 121_000,
      terminals: [{ updatedAt: Date.now(), paneId: "pane-stale", task: "Checking the completion gate", context: "Prevent false completion claims by requiring fresh cockpit evidence", now: "Running verification", contextSource: "opening-request", statusSummaryGoalSource: "opening-request" }],
    });
    expect(stale).toContain("snapshot is missing or stale");

    const stalePane = run({
      updatedAt: Date.now(),
      terminals: [{ updatedAt: Date.now() - 121_000, paneId: "pane-stale-record", task: "Checking the completion gate", context: "Prevent false completion claims by requiring fresh cockpit evidence", now: "Running verification", contextSource: "opening-request", statusSummaryGoalSource: "opening-request" }],
    });
    expect(stalePane).toContain("stale-pane-evidence");

    const malformedInput = run({}, "{");
    expect(malformedInput).toContain("approval hook input is not valid JSON");

    const missingInput = run({}, "");
    expect(missingInput).toContain("approval hook input is unavailable");

    const unidentified = run({
      updatedAt: Date.now(),
      terminals: [{ updatedAt: Date.now(), task: "Checking the completion gate", context: "Prevent false completion claims by requiring fresh cockpit evidence", now: "Running verification", contextSource: "opening-request", statusSummaryGoalSource: "opening-request" }],
    });
    expect(unidentified).toContain("missing-pane-identity");

    const malformed = run({
      updatedAt: Date.now(),
      terminals: [null],
    });
    expect(malformed).toContain("malformed-terminal-record");

    const allowed = run({
      updatedAt: Date.now(),
      terminals: [{ updatedAt: Date.now(), paneId: "pane-valid", task: "Implementing the requested completion gate", context: "Prevent false completion claims by requiring fresh cockpit evidence", now: "Running focused verification", contextSource: "opening-request", statusSummaryGoalSource: "opening-request", statusSummaryConfidence: "high" }],
    });
    expect(allowed).toBe("");

    const lowConfidence = run({
      updatedAt: Date.now(),
      terminals: [{ updatedAt: Date.now(), paneId: "pane-low-confidence", task: "Implementing the requested completion gate", context: "Prevent false completion claims by requiring fresh cockpit evidence", now: "Running focused verification", contextSource: "opening-request", statusSummaryGoalSource: "opening-request", statusSummaryConfidence: "medium" }],
    });
    expect(lowConfidence).toContain("sure-gate-requires-high-confidence");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("map nodes subscribe to their own tab and live PTY metadata", () => {
  const source = mapSource();
  const nodeView = source.match(
    /function CanvasNodeViewImpl[\s\S]*?(?=const CanvasNodeView = memo)/,
  )?.[0] ?? "";

  expect(nodeView).toContain(
    "const linkedTab = useWorkspaceStore((state) =>",
  );
  expect(nodeView).toContain(
    "(node.terminalTabId\n      ? state.tabs.find((tab) => tab.id === node.terminalTabId)",
  );
  expect(nodeView).toContain(
    "state.tabs.find(\n      (tab) =>\n        tab.terminals.some(",
  );
  expect(nodeView).toContain("node.linkedTerminalPaneId");
  expect(nodeView).toContain("restoredNodePaneIds.has(terminal.paneId)");
  expect(nodeView).toContain(
    "linkedTab?.terminals.length === 1 ? workstream?.statusSummary : undefined",
  );
  expect(nodeView).toContain(
    "linkedTerminalId ? state.liveCwds[linkedTerminalId] : undefined",
  );
  expect(nodeView).toContain(
    "linkedTerminalId ? state.liveGitRoots[linkedTerminalId] : undefined",
  );
  expect(nodeView).not.toContain(
    "const tabs = useWorkspaceStore((state) => state.tabs);",
  );
  expect(nodeView).not.toContain(
    "const liveCwds = useWorkspaceStore((state) => state.liveCwds);",
  );
});

test("new terminal map nodes retain the stable pane identity", () => {
  const helpers = readFileSync("src/stores/workspaceCanvasHelpers.ts", "utf8");
  const nodeFactory = helpers.match(
    /export function terminalNodeForTab[\s\S]*?\n}\n/,
  )?.[0] ?? "";

  expect(nodeFactory).toContain("linkedTerminalPaneId: tab.activePaneId");
});

test("hydrated terminal map cards preserve their exact saved pane", () => {
  const helpers = readFileSync("src/stores/workspaceCanvasHelpers.ts", "utf8");
  const normalization = helpers.match(
    /export function normalizeCanvasState[\s\S]*?\n}\n/,
  )?.[0] ?? "";

  expect(normalization).toContain("terminal.id === node.terminalPtyId");
  expect(normalization).toContain("terminal.paneId === node.linkedTerminalPaneId");
  expect(normalization).toContain("recovery identity, not a view");
});

test("map terminal task row keeps its reserved height when live text changes", () => {
  const source = mapSource();
  const nodeView =
    source.match(
      /function CanvasNodeViewImpl[\s\S]*?(?=const CanvasNodeView = memo)/,
    )?.[0] ?? "";

  // The goal/task/now strip must exist for every card and must not be mounted
  // behind a condition: a strip that appears and disappears resizes the
  // terminal under it (the up/down shove the operator reported). Since the
  // shared PaneContextPanel replaced the hand-built row, the strip is that
  // panel in compact mode: one non-wrapping, one-line-clamped row, so the task
  // part showing or hiding never changes its height.
  expect(codeShape(nodeView)).toMatch(/\}\s*<\/div>\s*<PaneContextPanel goal=\{terminalPanelGoal\}[^>]*compact\/>/);
  const panelCss = readFileSync("src/components/PaneContextPanel.css", "utf8");
  expect(panelCss).toMatch(/\.pane-context-compact \{[^}]*flex-wrap:nowrap/);
  expect(panelCss).toMatch(/\.pane-context-compact \.pane-context-details summary > span \{[^}]*-webkit-line-clamp:1/);

  // And its box height is fixed rather than derived from the text, so a short
  // task and a two-line task occupy exactly the same space.
  const source2 = mapSource();
  const titleStyle =
    source2.match(/terminalStatusTitle: \{[\s\S]*?\n  \},/)?.[0] ?? "";
  expect(titleStyle).toMatch(/\n\s*height: \d+,/);
  expect(titleStyle).not.toMatch(/\n\s*minHeight:/);
});

test("workspace surface reconciles every durable pane while rendering the active tab", () => {
  const source = readFileSync("src/components/WorkspaceSurface.tsx", "utf8");

  // The surface renders the active tab and subscribes narrowly, so an unrelated
  // tab's churn cannot re-render every pane.
  expect(source).toContain(
    "state.tabs.find((tab) => tab.id === state.activeTabId)",
  );
  expect(source).toContain("activeTabIndex");

  // Session reconciliation is NOT the surface's job: the daemon owns PTYs, and
  // ensuring a session belongs to the pane that mounts it. Keeping that loop
  // here is what made startup re-ensure every pane on each render.
  expect(source).not.toContain('invoke("daemon_ensure_session"');
  const terminalCanvas = readFamily(["src/components/TerminalCanvas.tsx", "src/components/terminalCanvasHelpers.ts"]);
  expect(terminalCanvas).toContain('"daemon_ensure_session"');
});

test("selected map agent panes suppress synchronized-output control residue", () => {
  const terminalCanvas = readFamily(["src/components/TerminalCanvas.tsx", "src/components/terminalCanvasHelpers.ts"]);
  const vtGrid = readFileSync("src-tauri/src/vt_grid.rs", "utf8");
  const mapVerifier = readFileSync("scripts/verify-map-terminals.mjs", "utf8");

  const projectionGuard = terminalCanvas.match(
    /const preservesProjectionSize = \(\) =>[\s\S]*?;\n\n    channel\.onmessage/,
  );
  const projectionClip = terminalCanvas.match(
    /const applyProjectionClip = \(\) => \{[\s\S]*?\n    \};/,
  );
  expect(projectionGuard?.[0]).toContain("modesRef.current.altScreen");
  expect(projectionGuard?.[0]).not.toContain("modesRef.current.mouseReport");
  expect(projectionGuard?.[0]).not.toContain(
    "modesRef.current.alternateScroll",
  );
  expect(projectionGuard?.[0]).not.toContain("modesRef.current.sgrMouse");
  expect(projectionGuard?.[0]).not.toContain("modesRef.current.bracketedPaste");
  expect(projectionGuard?.[0]).not.toContain("modesRef.current.appCursor");
  // Viewport CLIP, not down-scale: render at 1:1 (no Math.min scale-to-fit that
  // made text tiny) and anchor the bottom rows; the shell's overflow:hidden clips.
  expect(projectionClip?.[0]).toContain(
    "Math.min(0, shell.clientHeight - logicalH)",
  );
  expect(projectionClip?.[0]).toContain("translateY");
  expect(projectionClip?.[0]).not.toContain("scale(");
  expect(codeShape(terminalCanvas)).toContain(
    codeShape(
      "syncOverlaySize(); if (preservesProjectionSize()) { applyProjectionClip(); }",
    ),
  );
  expect(terminalCanvas).toContain("true alt-screen TUI mode");
  expect(vtGrid).toContain("strip_unsupported_control_sequences");
  expect(vtGrid).toContain('SYNC_OUTPUT_ON: &[u8] = b"\\x1b[?2026h"');
  expect(vtGrid).toContain('SYNC_OUTPUT_OFF: &[u8] = b"\\x1b[?2026l"');
  expect(vtGrid).toContain("synchronized_output_markers_never_render_as_text");
  expect(vtGrid).toContain(
    "split_synchronized_output_markers_never_render_as_text",
  );
  expect(mapVerifier).toContain(
    "preserve alternate-screen terminals with a 1:1 viewport clip (no down-scale)",
  );
});

test("map terminal activation owns tab, pane, and focused terminal before paste", () => {
  const source = mapSource();
  const activationBlock =
    source.match(
      /const activateTerminalNode = useCallback\(\(\) => \{[\s\S]*?\n  \}, \[/,
    )?.[0] ?? "";

  expect(activationBlock).toContain("selectCanvasNode(node.id)");
  expect(activationBlock).toContain("setActiveTab(terminalTabId)");
  expect(activationBlock).toContain(
    "setActivePane(terminalTabId, terminalPaneId)",
  );
  expect(codeShape(activationBlock)).toContain(
    codeShape(
      "setActiveTerminal(linkedTerminalId ?? `terminal-${terminalTabId}-${terminalPaneId}`)",
    ),
  );
});

test("agent cards expose a direct terminal connection", () => {
  const source = mapSource();
  const connectButton = source.match(
    /data-testid=\"canvas-agent-connect-terminal\"[\s\S]*?<\/button>/,
  )?.[0] ?? "";

  expect(connectButton).toContain('data-testid="canvas-agent-connect-terminal"');
  expect(connectButton).toContain('title="Connect terminal"');
  expect(connectButton).toContain("connectLinkedTerminal()");
  expect(connectButton).toContain("onPointerDown");
  expect(connectButton).not.toContain("openLinkedTerminal()");
  expect(source).toContain('data-testid="canvas-terminal-connect-terminal"');
  expect(source).toContain('{tabUnstarted ? "Start terminal" : "Connect terminal"}</span>');
});

test("map Connect terminal selects the pane without leaving the map", () => {
  const source = mapSource();
  const terminalCanvas = readFamily(["src/components/TerminalCanvas.tsx", "src/components/terminalCanvasHelpers.ts", "src/components/TerminalCanvasHud.tsx"]);
  const terminal = readFileSync("src/components/Terminal.tsx", "utf8");
  const connectionBlock = source.match(
    /const connectLinkedTerminal = useCallback\(\(\) => \{[\s\S]*?\n  \}, \[/,
  )?.[0] ?? "";

  expect(connectionBlock).toContain("selectCanvasNode(node.id)");
  expect(connectionBlock).toContain("focusNode(node, FOCUS_TERMINAL_ZOOM)");
  expect(connectionBlock).toContain("setActiveTab(currentTab.id)");
  expect(connectionBlock).toContain("setActivePane(currentTab.id, targetPaneId)");
  expect(connectionBlock).toContain("setActiveTerminal(");
  expect(connectionBlock).toContain("currentNode.linkedTerminalPaneId");
  expect(connectionBlock).not.toContain("currentTab.activePaneId");
  expect(connectionBlock).toMatch(/currentTab\.terminals\.length\s*===\s*1\s*\?\s*currentTab\.terminals\[0\]\s*:\s*undefined/);
  expect(connectionBlock).toContain("setConnectionGeneration");
  // Reconnect goes through the shared runtime wrapper rather than the low-level
  // helper, so the map button and dock startup take the identical path.
  expect(connectionBlock).toContain("reconnectSavedAgentPanes(");
  // The redraw nudge and the sidecar read moved to the pane that owns them, so
  // Connect no longer pokes the session behind the renderer's back.
  expect(connectionBlock).not.toContain('invoke("daemon_write_session"');
  expect(terminalCanvas).toContain('invoke("daemon_write_session"');
  expect(source).toContain('"agent_status_read_sidecar"');
  expect(connectionBlock).toContain("focusConnectedInput");
  expect(connectionBlock).toContain("requestAnimationFrame(focusConnectedInput)");
  expect(source).toContain("onPointerDown={(event) => event.stopPropagation()}");
  expect(connectionBlock).toContain("attempts < 600");
  expect(connectionBlock).not.toContain("inputs[0]");
  // Focus the input belonging to THIS pane, never whichever one is first.
  expect(connectionBlock).toContain("input.dataset.terminalSessionId ??");
  expect(source).toContain("const connectionActive = connectedTerminalId !== null;");
  expect(source).toContain("(live || connectionActive)");
  expect(source).toContain("onCanvasInputReady={");
  expect(source).toContain("focusConnectedCanvasInput");
  expect(connectionBlock).not.toContain('setWorkspaceMode("split")');
  expect(terminalCanvas).toContain('data-terminal-session-id={sessionId}');
  expect(terminalCanvas).toContain("if (!runtimeActive) return;");
  expect(terminalCanvas).toContain("focusInput();");
  expect(terminalCanvas).toContain("onInputReady?.(input, sessionId);");
  expect(terminal).toContain("onInputReady={onCanvasInputReady}");
  expect(terminal).toContain("runtimeActive={runtimeActive && isRuntimeVisible}");
  expect(source).toContain('title="Open full terminal"');
  expect(source).toContain("openLinkedTerminal();");
  expect(source).toContain("onOpen={connectLinkedTerminal}");
  expect(source).not.toContain("onOpen={openLinkedTerminal}");
});

test("automatic sidebar reconnect checks for another live conversation owner", () => {
  const source = sidebarSource();
  const runtime = readFileSync("src/lib/agentReconnectRuntime.ts", "utf8");

  expect(source).toContain("reconnectSavedAgentPanes");
  expect(runtime).toContain("conversationOwner:");
  expect(runtime).toContain('"agent_conversation_owner"');
  expect(runtime).toContain("rebindOwnedConversation:");
  expect(runtime).toContain("rebindSavedPaneToLiveOwner");
  expect(runtime).not.toContain('"agent_conversation_has_other_owner"');
});

test("clicking map Connect terminal reconnects an unselected session in canvas", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { workspaceUiState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
      tabs: [
        {
          id: "tab-reconnect",
          title: "Reconnect session",
          groupId: null,
          initialCwd: "/tmp/termfleet-reconnect",
           terminals: [
             {
               id: "pty-reconnect-active",
               paneId: "pane-reconnect-active",
               cols: 80,
               rows: 24,
               status: "exited",
             },
             {
               id: "pty-reconnect-card",
               paneId: "pane-reconnect-card",
               cols: 80,
               rows: 24,
               status: "exited",
             },
           ],
           splitLayout: { id: "pane-reconnect-active", type: "terminal" },
           activePaneId: "pane-reconnect-active",
        },
      ],
      activeTabId: null,
      activeTerminalId: null,
      canvasState: {
        nodes: [
          {
              id: "map-node-reconnect-card",
              type: "terminal",
              title: "Reconnect session",
              terminalTabId: "tab-reconnect",
              linkedTerminalPaneId: "pane-reconnect-card",
            x: 100,
            y: 100,
            width: 820,
            height: 460,
          },
        ],
        selectedNodeId: null,
        selectedNodeIds: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  const connect = page.getByTestId("canvas-terminal-connect-terminal");
  await expect(connect).toBeVisible();
  await connect.click();

  const state = await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: { getState: () => Record<string, unknown> };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const current = store.getState();
    const ui = current.workspaceUiState as Record<string, unknown>;
    const canvas = current.canvasState as Record<string, unknown>;
    return {
      workspaceMode: ui.workspaceMode,
      activeTabId: current.activeTabId,
      activeTerminalId: current.activeTerminalId,
      selectedNodeId: canvas.selectedNodeId,
      zoom: (canvas.viewport as { zoom: number }).zoom,
      focusedInput: document.activeElement?.getAttribute("data-terminal-session-id"),
    };
  });

  expect(state.workspaceMode).toBe("canvas");
  expect(state.activeTabId).toBe("tab-reconnect");
  expect(state.activeTerminalId).toBe("terminal-tab-reconnect-pane-reconnect-card");
  expect(state.selectedNodeId).toBe("map-node-reconnect-card");
  expect(state.zoom).toBe(1);
});

test("AskUserQuestion mouse-report prompts do not trigger map layout reconciliation", () => {
  const terminalCanvas = readFamily(["src/components/TerminalCanvas.tsx", "src/components/terminalCanvasHelpers.ts"]);
  const projectionGuard = terminalCanvas.match(
    /const preservesProjectionSize = \(\) =>[\s\S]*?;\n\n    channel\.onmessage/,
  );

  expect(projectionGuard?.[0]).toContain("modesRef.current.altScreen");
  expect(projectionGuard?.[0]).not.toContain("modesRef.current.mouseReport");
  expect(projectionGuard?.[0]).not.toContain("modesRef.current.sgrMouse");
  expect(projectionGuard?.[0]).not.toContain(
    "modesRef.current.alternateScroll",
  );
  expect(terminalCanvas).toMatch(
    /AskUserQuestion-style primary-screen\s+\/\/ prompts/,
  );
});

test("map terminal wheel navigation does not force the viewport back to live output", () => {
  const terminalCanvas = readFamily(["src/components/TerminalCanvas.tsx", "src/components/terminalCanvasHelpers.ts"]);
  const wheelBlock = terminalCanvas.match(
    /const handleWheel = \(event: React\.WheelEvent\) => \{[\s\S]*?\n  \};/,
  )?.[0] ?? "";

  expect(wheelBlock).toContain('"canvas-wheel"');
  expect(wheelBlock).toContain("if (up) userViewportLockedRef.current = true;");
  expect(terminalCanvas).toContain("if (userViewportLockedRef.current) return;");
});

test("inactive map previews do not refresh full snapshots every second", () => {
  const terminalCanvas = readFamily(["src/components/TerminalCanvas.tsx", "src/components/terminalCanvasHelpers.ts"]);
  expect(terminalCanvas).toContain("BACKGROUND_SNAPSHOT_INTERVAL_MS = 10_000");
  expect(terminalCanvas).toContain("}, BACKGROUND_SNAPSHOT_INTERVAL_MS);");
  expect(terminalCanvas).not.toContain("}, 1000);");
});

test("map terminal keeps the user viewport while agent work continues", () => {
  const terminalCanvas = readFamily(["src/components/TerminalCanvas.tsx", "src/components/terminalCanvasHelpers.ts"]);
  const scheduleBlock = terminalCanvas.match(
    /const scheduleScrollToBottom = \(\) => \{[\s\S]*?\n  \};/,
  )?.[0] ?? "";
  const wheelBlock = terminalCanvas.match(
    /const handleWheel = \(event: React\.WheelEvent\) => \{[\s\S]*?\n  \};/,
  )?.[0] ?? "";

  expect(terminalCanvas).toContain("const userViewportLockedRef = useRef(false)");
  expect(scheduleBlock).toContain("if (userViewportLockedRef.current) return;");
  expect(scheduleBlock).not.toContain("preserveViewportForInputRef");
  expect(wheelBlock).toContain("if (up) userViewportLockedRef.current = true;");
  expect(terminalCanvas).toContain(
    "if (userViewportLockedRef.current && buffer.displayOffset === 0)",
  );
});

async function imageRegionStats(
  page: import("@playwright/test").Page,
  screenshot: Buffer,
  box: { x: number; y: number; width: number; height: number },
) {
  return page.evaluate(
    async ({ dataUrl, box }) => {
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("Failed to decode screenshot"));
        image.src = dataUrl;
      });
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas 2D context is unavailable");
      context.drawImage(image, 0, 0);
      const x = Math.max(0, Math.floor(box.x));
      const y = Math.max(0, Math.floor(box.y));
      const width = Math.max(
        1,
        Math.min(canvas.width - x, Math.floor(box.width)),
      );
      const height = Math.max(
        1,
        Math.min(canvas.height - y, Math.floor(box.height)),
      );
      const pixels = context.getImageData(x, y, width, height).data;
      let brightPixels = 0;
      let edgePixels = 0;
      let previous = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        const luminance =
          pixels[index] * 0.2126 +
          pixels[index + 1] * 0.7152 +
          pixels[index + 2] * 0.0722;
        if (luminance > 120) brightPixels += 1;
        if (index > 0 && Math.abs(luminance - previous) > 26) edgePixels += 1;
        previous = luminance;
      }
      return { brightPixels, edgePixels, width, height };
    },
    {
      dataUrl: `data:image/png;base64,${screenshot.toString("base64")}`,
      box,
    },
  );
}

test("MASTER_PLAN task parser keeps summary table titles and statuses readable", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });

  const result = await page.evaluate(async () => {
    const { parseMasterPlanTasks } =
      await import("/src/lib/masterPlanTasks.ts");
    return parseMasterPlanTasks(`
| ID         | Title                            | Priority | Status            | Dependencies |
| ---------- | -------------------------------- | -------- | ----------------- | ------------ |
| MC-001     | Preserve canvas workspace mode   | P2       | DONE              | -            |
| ~~TC-014~~ | Native VTE path abandoned        | P2       | DONE (2026-05-28) | TC-017       |
| TC-019     | Warp-style chrome redesign       | P2       | IN_PROGRESS       | -            |

### TC-019: Warp-style chrome redesign

Acceptance:

- DONE: Preserve existing terminal behavior.
- TODO: Add stable task sidebar rows.
- BLOCKED: Waiting for screenshot approval.
`);
  });

  expect(result).toEqual([
    {
      id: "MC-001",
      title: "Preserve canvas workspace mode",
      status: "done",
      rawStatus: "DONE",
      priority: "P2",
    },
    {
      id: "TC-014",
      title: "Native VTE path abandoned",
      status: "done",
      rawStatus: "DONE (2026-05-28)",
      priority: "P2",
    },
    {
      id: "TC-019",
      title: "Warp-style chrome redesign",
      status: "in-progress",
      rawStatus: "IN_PROGRESS",
      priority: "P2",
      checklist: [
        {
          id: "TC-019-1",
          text: "Preserve existing terminal behavior.",
          status: "done",
          rawStatus: "DONE",
        },
        {
          id: "TC-019-2",
          text: "Add stable task sidebar rows.",
          status: "todo",
          rawStatus: "TODO",
        },
        {
          id: "TC-019-3",
          text: "Waiting for screenshot approval.",
          status: "blocked",
          rawStatus: "BLOCKED",
        },
      ],
    },
  ]);
});

test("unchanged MASTER_PLAN tasks do not refresh the whole map", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    const { masterPlanTaskMapsEqual } =
      await import("/src/lib/masterPlanTasks.ts");
    const previous = {
      "/project": [
        {
          id: "TC-001",
          title: "Keep terminals live",
          status: "in-progress",
          rawStatus: "IN_PROGRESS",
        },
      ],
    };
    return {
      unchanged: masterPlanTaskMapsEqual(
        previous,
        JSON.parse(JSON.stringify(previous)),
      ),
      changed: masterPlanTaskMapsEqual(previous, {
        "/project": [
          { ...previous["/project"][0], status: "done", rawStatus: "DONE" },
        ],
      }),
    };
  });

  expect(result).toEqual({ unchanged: true, changed: false });
});

test("unchanged MASTER_PLAN contents reuse the parsed task tree", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    const { cachedMasterPlanTasks } =
      await import("/src/lib/masterPlanTasks.ts");
    const contents =
      "| ID | Title | Status |\n| - | - | - |\n| TC-001 | Keep terminals live | IN_PROGRESS |";
    const first = cachedMasterPlanTasks(undefined, contents);
    const second = cachedMasterPlanTasks(first, contents);
    return {
      reusedEntry: first === second,
      reusedTasks: first.tasks === second.tasks,
    };
  });

  expect(result).toEqual({ reusedEntry: true, reusedTasks: true });
});

test("background live map terminals render at a bounded cadence", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    const {
      mapTerminalFrameGapMs,
      mapTerminalTransportMode,
      shouldRefreshMapSnapshot,
    } = await import("/src/lib/mapRenderCadence.ts");
    return {
      selectedInput: mapTerminalFrameGapMs(true, true, true),
      selectedIdle: mapTerminalFrameGapMs(true, true, false),
      background: mapTerminalFrameGapMs(true, false, false),
      split: mapTerminalFrameGapMs(false, true, false),
      selectedTransport: mapTerminalTransportMode(true, true),
      backgroundTransport: mapTerminalTransportMode(true, false),
      firstSnapshot: shouldRefreshMapSnapshot(null, 7),
      unchangedSnapshot: shouldRefreshMapSnapshot(7, 7),
      changedSnapshot: shouldRefreshMapSnapshot(7, 8),
    };
  });

  expect(result).toEqual({
    selectedInput: 0,
    selectedIdle: 125,
    background: 1000,
    split: 0,
    selectedTransport: "diffs",
    backgroundTransport: "snapshot",
    firstSnapshot: true,
    unchangedSnapshot: false,
    changedSnapshot: true,
  });
});

test("terminal task binding uses an in-app searchable picker", async ({
  page,
}) => {
  const plan = `
| ID         | Title                            | Priority | Status            | Dependencies |
| ---------- | -------------------------------- | -------- | ----------------- | ------------ |
| MC-001     | Preserve canvas workspace mode   | P2       | DONE              | -            |
| TC-018     | BiDi terminal shaping            | P2       | TODO              | -            |
| TC-019     | Warp-style chrome redesign       | P2       | IN_PROGRESS       | -            |
`;

  await page.addInitScript((masterPlan) => {
    let callbackId = 1;
    const callbacks = new Map<number, unknown>();
    window.prompt = () => {
      throw new Error("Task binding must not use window.prompt");
    };
    (
      window as typeof window & {
        __TAURI_INTERNALS__?: Record<string, unknown>;
      }
    ).__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main" },
      },
      callbacks,
      transformCallback(callback: unknown) {
        const id = callbackId++;
        callbacks.set(id, callback);
        return id;
      },
      unregisterCallback(id: number) {
        callbacks.delete(id);
      },
      async invoke(command: string) {
        if (command === "fs_read_file") return masterPlan;
        if (command === "daemon_status")
          return { reachable: false, mode: "browser" };
        if (command === "daemon_ensure_running")
          return { reachable: false, mode: "browser", message: "browser" };
        if (command === "grid_snapshot") {
          return JSON.stringify({
            cols: 80,
            rows: 24,
            cursor: { col: 0, line: 0 },
            cursorVisible: false,
            altScreen: false,
            cells: [],
          });
        }
        return null;
      },
      convertFileSrc(path: string) {
        return path;
      },
    };
  }, plan);

  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  // With the desktop bridge mocked, startup restore runs to completion and would
  // replace a fixture written before it finishes.
  await expect(page.locator("#termfleet-startup")).toHaveCount(0);
  await page.waitForTimeout(500);

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            workspaceUiState: Record<string, unknown>;
            reconcileProjectGroups: () => void;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const group = {
      id: "group-termfleet",
      name: "TermFleet OSS",
      color: "#7aa2f7",
      projectRoot: "/workspace/termfleet",
      lastActiveTabId: "tab-shell",
    };
    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        canvasSidebarCollapsed: true,
        primarySidebarCollapsed: true,
      },
      groups: [group],
      terminalGroups: [group],
      tabs: [
        {
          id: "tab-shell",
          title: "Terminal",
          emoji: "[]",
          color: "#7aa2f7",
          groupId: "group-termfleet",
          initialCwd: "/workspace/termfleet",
          terminals: [
            {
              id: "pty-shell",
              paneId: "pane-shell",
              cols: 80,
              rows: 24,
              status: "running",
            },
          ],
          splitLayout: { id: "pane-shell", type: "terminal" },
          activePaneId: "pane-shell",
        },
      ],
      activeTabId: "tab-shell",
      canvasState: {
        selectedNodeId: "node-shell",
        selectedNodeIds: ["node-shell"],
        viewport: { x: 80, y: 80, zoom: 1 },
        nodes: [
          {
            id: "node-shell",
            type: "terminal",
            title: "Terminal",
            terminalTabId: "tab-shell",
            x: 0,
            y: 0,
            width: 820,
            height: 460,
          },
        ],
      },
    });
    store.getState().reconcileProjectGroups();
  });

  await page.getByLabel("Bind MASTER_PLAN task").click();
  await expect(page.getByTestId("task-binding-picker")).toBeVisible();
  await expect(
    page
      .getByTestId("task-binding-option")
      .filter({ hasText: "Warp-style chrome redesign" }),
  ).toBeVisible();
  await expect(
    page.getByTestId("task-binding-option").filter({ hasText: "Unknown DONE" }),
  ).toHaveCount(0);

  await page.getByTestId("task-binding-search").fill("warp");
  await expect(page.getByTestId("task-binding-option")).toHaveCount(1);
  await page.getByTestId("task-binding-option").click();

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: {
                  nodes: Array<{
                    id: string;
                    taskBinding?: { taskId: string; planPath?: string };
                  }>;
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        return store
          ?.getState()
          .canvasState.nodes.find((node) => node.id === "node-shell")
          ?.taskBinding;
      }),
    )
    .toEqual({
      taskId: "TC-019",
      planPath: "/workspace/termfleet/MASTER_PLAN.md",
    });

  await page.getByLabel("Change task binding").click();
  await page.getByTestId("task-binding-clear").click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: {
                  nodes: Array<{
                    id: string;
                    taskBinding?: { taskId: string };
                  }>;
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        return (
          store
            ?.getState()
            .canvasState.nodes.find((node) => node.id === "node-shell")
            ?.taskBinding ?? null
        );
      }),
    )
    .toBeNull();

  await page.getByLabel("Bind MASTER_PLAN task").click();
  await page.getByTestId("task-binding-manual-input").fill("TC-777");
  await page.getByTestId("task-binding-manual-bind").click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: {
                  nodes: Array<{
                    id: string;
                    taskBinding?: { taskId: string; planPath?: string };
                  }>;
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        return store
          ?.getState()
          .canvasState.nodes.find((node) => node.id === "node-shell")
          ?.taskBinding;
      }),
    )
    .toEqual({
      taskId: "TC-777",
      planPath: "/workspace/termfleet/MASTER_PLAN.md",
    });
});

test("S2.133 task binding modal groups by priority, keeps active filters visible during search, and never overlaps titles with status pills", async ({
  page,
}) => {
  const longP0Title =
    "S2.133 CRITICAL REGRESSION WITH AN EXTREMELY LONG UPPERCASE TITLE THAT MUST ELLIPSIS CLEANLY WITHOUT EVER OVERLAPPING THE RIGHT ALIGNED STATUS PILL IN THE PICKER ROW";
  const plan = `
| ID     | Title | Priority | Status | Dependencies |
| ------ | ----- | -------- | ------ | ------------ |
| MC-001 | Completed baseline task | P0 | DONE | - |
| S2-133 | ${longP0Title} | P0 | IN_PROGRESS | - |
| S2-128 | Model and effort selector for helpers | P1 | TODO | - |
`;

  await page.addInitScript((masterPlan) => {
    let callbackId = 1;
    const callbacks = new Map<number, unknown>();
    (
      window as typeof window & {
        __TAURI_INTERNALS__?: Record<string, unknown>;
      }
    ).__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main" },
      },
      callbacks,
      transformCallback(callback: unknown) {
        const id = callbackId++;
        callbacks.set(id, callback);
        return id;
      },
      async invoke(cmd: string) {
        if (cmd === "fs_read_file") return masterPlan;
        if (cmd === "daemon_status") return { reachable: false, mode: "browser" };
        if (cmd === "daemon_ensure_running")
          return { reachable: false, mode: "browser", message: "browser" };
        if (cmd === "grid_snapshot") {
          return JSON.stringify({
            cols: 80,
            rows: 24,
            cursor: { col: 0, line: 0 },
            cursorVisible: false,
            altScreen: false,
            cells: [],
          });
        }
        return null;
      },
      convertFileSrc(path: string) {
        return path;
      },
    };
  }, plan);

  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await expect(page.locator("#termfleet-startup")).toHaveCount(0);
  await page.waitForTimeout(400);

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            workspaceUiState: Record<string, unknown>;
            reconcileProjectGroups: () => void;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const group = {
      id: "group-termfleet",
      name: "TermFleet",
      color: "#7aa2f7",
      projectRoot: "/workspace/termfleet",
      lastActiveTabId: "tab-shell",
    };
    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        canvasSidebarCollapsed: true,
        primarySidebarCollapsed: true,
      },
      groups: [group],
      terminalGroups: [group],
      tabs: [
        {
          id: "tab-shell",
          title: "Terminal",
          emoji: "[]",
          color: "#7aa2f7",
          groupId: "group-termfleet",
          initialCwd: "/workspace/termfleet",
          terminals: [
            {
              id: "pty-shell",
              paneId: "pane-shell",
              cols: 80,
              rows: 24,
              status: "running",
            },
          ],
          splitLayout: { id: "pane-shell", type: "terminal" },
          activePaneId: "pane-shell",
        },
      ],
      activeTabId: "tab-shell",
      canvasState: {
        selectedNodeId: "node-shell",
        selectedNodeIds: ["node-shell"],
        viewport: { x: 80, y: 80, zoom: 1 },
        nodes: [
          {
            id: "node-shell",
            type: "terminal",
            title: "Terminal",
            terminalTabId: "tab-shell",
            x: 0,
            y: 0,
            width: 820,
            height: 460,
          },
        ],
      },
    });
    store.getState().reconcileProjectGroups();
  });

  await page.getByLabel("Bind MASTER_PLAN task").click();
  await expect(page.getByTestId("task-binding-picker")).toBeVisible();

  // Priority groups appear in order: P0 -> P1 -> done.
  const groupOrder = await page
    .locator('[data-testid^="task-binding-group-"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
  expect(groupOrder).toEqual([
    "task-binding-group-P0",
    "task-binding-group-P1",
    "task-binding-group-done",
  ]);

  // Long title column never overlaps the right-aligned status pill.
  const geometry = await page
    .locator('[data-testid="task-binding-option"][data-task-id="S2-133"]')
    .evaluate((row) => {
      const children = Array.from(row.children);
      const bodyCol = children[1]?.getBoundingClientRect();
      const titleEl = children[1]?.firstElementChild?.getBoundingClientRect();
      const statusEl = children[2]?.getBoundingClientRect();
      return {
        bodyRight: bodyCol?.right ?? 0,
        titleRight: titleEl?.right ?? 0,
        statusLeft: statusEl?.left ?? 0,
      };
    });
  expect(geometry.titleRight).toBeLessThanOrEqual(geometry.statusLeft + 1);
  expect(geometry.bodyRight).toBeLessThanOrEqual(geometry.statusLeft + 1);

  // Open-only chip hides done tasks.
  await page.getByTestId("task-binding-filter-open").click();
  await expect(page.getByTestId("task-binding-group-done")).toHaveCount(0);

  // Active P0 chip stays visible even when search narrows to a P1 task, so the user can toggle it off.
  await page.getByTestId("task-binding-filter-p0").click();
  await page.getByTestId("task-binding-search").fill("effort");
  await expect(page.getByTestId("task-binding-option")).toHaveCount(0);
  await expect(page.getByTestId("task-binding-filter-p0")).toBeVisible();

  // Toggling P0 off reveals the matching P1 task.
  await page.getByTestId("task-binding-filter-p0").click();
  await expect(page.getByTestId("task-binding-option")).toHaveCount(1);
});

test("split terminals stay smooth while map terminals enlarge with hard edges", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });

  const result = await page.evaluate(async () => {
    const ReactModule = await import("/node_modules/.vite/deps/react.js");
    const ReactDom =
      await import("/node_modules/.vite/deps/react-dom_client.js");
    const { TerminalCanvas } =
      await import("/src/components/TerminalCanvas.tsx");
    const { snapshotPreviewRows } =
      await import("/src/lib/snapshotPreviewRows.ts");
    const React = ReactModule.default ?? ReactModule;
    const createRoot = ReactDom.createRoot ?? ReactDom.default.createRoot;

    const renderStyles = async (extraProps: Record<string, unknown>) => {
      const host = document.createElement("div");
      host.style.width = "640px";
      host.style.height = "360px";
      document.body.appendChild(host);

      const root = createRoot(host);
      root.render(
        React.createElement(TerminalCanvas, {
          sessionId: "visual-regression",
          renderScale: 2,
          cols: 80,
          rows: 24,
          ...extraProps,
        }),
      );
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );

      const styles = Array.from(host.querySelectorAll("canvas")).map((canvas) => {
        const element = canvas as HTMLCanvasElement;
        return {
          inline: element.style.imageRendering,
          computed: getComputedStyle(element).imageRendering,
        };
      });
      root.unmount();
      host.remove();
      return styles;
    };

    const splitStyles = await renderStyles({});
    const mapStyles = await renderStyles({ mapProjection: true });

    const magenta = { c: "[", fg: "#ff00ff", bg: "#000000" };
    const green = { c: "=", fg: "#00ff00", bg: "#000000" };
    const blank = { c: " ", fg: "#d0d0d0", bg: "#000000" };
    const row = [
      ...Array.from({ length: 24 }, () => ({ ...magenta })),
      ...Array.from({ length: 44 }, () => ({ ...green })),
      ...Array.from({ length: 28 }, () => ({ ...blank })),
    ];
    const snapshot = {
      cols: row.length,
      rows: 1,
      cursor: { col: 0, line: 0 },
      cursorVisible: false,
      altScreen: false,
      cells: [row],
    };

    const rows = snapshotPreviewRows(snapshot, 1, 96);
    return {
      splitStyles,
      mapStyles,
      segmentCount: rows[0].segments.length,
      segmentText: rows[0].segments.map((segment) => segment.text).join(""),
    };
  });

  // The split pane is never CSS-scaled, so it keeps smooth scaling and its own
  // renderScale supersampling.
  expect(result.splitStyles).toHaveLength(2);
  for (const style of result.splitStyles) {
    expect(style.inline).toBe("auto");
    expect(style.computed).not.toBe("pixelated");
  }

  // The map CSS-upscales a backing store capped at 1.25x, so the upscale must be
  // nearest-neighbour or the glyphs smear into doubled, overlapping text.
  expect(result.mapStyles).toHaveLength(2);
  for (const style of result.mapStyles) {
    expect(style.inline).toBe("pixelated");
    expect(style.computed).toBe("pixelated");
  }

  expect(result.segmentCount).toBeLessThan(8);
  expect(result.segmentText.length).toBe(96);
});

test("overview preview sampling is capped and groups noisy terminal rows", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });

  const result = await page.evaluate(async () => {
    const { snapshotPreviewRows } =
      await import("/src/lib/snapshotPreviewRows.ts");

    const colors = ["#ff00ff", "#00ff00", "#00d0ff", "#d0d0d0"];
    const cells = Array.from({ length: 120 }, (_, rowIndex) =>
      Array.from({ length: 180 }, (_, colIndex) => {
        const block = Math.floor(colIndex / 12);
        const active = block % 3 !== 2;
        return {
          c: active ? String.fromCharCode(65 + ((rowIndex + block) % 26)) : " ",
          fg: colors[block % colors.length],
          bg: "#000000",
        };
      }),
    );

    const rows = snapshotPreviewRows({
      cols: 180,
      rows: 120,
      cursor: { col: 0, line: 0 },
      cursorVisible: false,
      altScreen: false,
      cells,
    });

    const segmentCounts = rows.map((row) => row.segments.length);
    const visibleChars = rows.map((row) =>
      row.segments.reduce((total, segment) => total + segment.text.length, 0),
    );

    return {
      rowCount: rows.length,
      maxSegments: Math.max(...segmentCounts),
      maxVisibleChars: Math.max(...visibleChars),
      totalSegments: segmentCounts.reduce((total, count) => total + count, 0),
    };
  });

  expect(result.rowCount).toBeLessThanOrEqual(14);
  expect(result.maxVisibleChars).toBeLessThanOrEqual(72);
  expect(result.maxSegments).toBeLessThanOrEqual(18);
  expect(result.totalSegments).toBeLessThan(14 * 72);
});

test("terminal map labels can be recolored from the right-click menu", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { workspaceUiState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
      tabs: [
        {
          id: "tab-color",
          title: "Build release lane",
          emoji: "[]",
          color: "#7aa2f7",
          groupId: null,
          initialCwd: "/tmp/termfleet-color",
          terminals: [
            {
              id: "pty-color",
              paneId: "pane-color",
              cols: 80,
              rows: 24,
              status: "running",
            },
          ],
          splitLayout: { id: "pane-color", type: "terminal" },
          activePaneId: "pane-color",
        },
      ],
      activeTabId: "tab-color",
      canvasState: {
        nodes: [
          {
            id: "node-color",
            type: "terminal",
            title: "Build release lane",
            terminalTabId: "tab-color",
            labelColor: "#ef6f72",
            x: 100,
            y: 100,
            width: 820,
            height: 460,
          },
        ],
        selectedNodeId: "node-color",
        selectedNodeIds: ["node-color"],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  await expect(page.getByTestId("canvas-terminal-connect-terminal")).toBeVisible();
  await expect
    .poll(() =>
      page.getByTestId("canvas-terminal-node-header-title").evaluate((title) => {
        const node = title.closest('[data-testid="canvas-terminal-node"]');
        return node
          ? {
              width: getComputedStyle(node).borderTopWidth,
              color: getComputedStyle(node).borderTopColor,
            }
          : { width: "", color: "" };
      }),
    )
    .toMatchObject({ width: "1px" });
  await expect
    .poll(() =>
      page.getByTestId("canvas-terminal-node-header-title").evaluate((title) => {
        const node = title.closest('[data-testid="canvas-terminal-node"]');
        return node ? getComputedStyle(node).borderTopColor : "";
      }),
    )
    .not.toBe("rgba(0, 0, 0, 0)");
  await expect(
    page.locator(
      '[data-pane-id="pane-color"].workspace-sidebar-row:not(.session-sidebar-row)',
    ),
  ).toHaveAttribute("data-panel-color", "#ef6f72");
  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { canvasState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    store.setState({
      canvasState: {
        ...store.getState().canvasState,
        selectedNodeId: null,
        selectedNodeIds: [],
      },
    });
  });
  await expect(
    page.locator(
      '[data-pane-id="pane-color"].workspace-sidebar-row:not(.session-sidebar-row)',
    ),
  ).toHaveAttribute("data-active", "false");
  await expect
    .poll(() =>
      page.getByTestId("canvas-terminal-node-header-title").evaluate((title) => {
        const node = title.closest('[data-testid="canvas-terminal-node"]');
        return node
          ? {
              width: getComputedStyle(node).borderTopWidth,
              color: getComputedStyle(node).borderTopColor,
            }
          : { width: "", color: "" };
      }),
    )
    .toMatchObject({ width: "1px" });
  await expect(
    page.locator(
      '[data-pane-id="pane-color"].workspace-sidebar-row:not(.session-sidebar-row)',
    ),
  ).toHaveAttribute("data-panel-color", "#ef6f72");
  await page
    .locator(
      '[data-pane-id="pane-color"].workspace-sidebar-row:not(.session-sidebar-row)',
    )
    .click();
  await page.getByRole("button", { name: "Sessions", exact: true }).click();
  await expect(
    page.locator('[data-pane-id="pane-color"].session-sidebar-row'),
  ).toHaveAttribute("data-panel-color", "#ef6f72");
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await expect(page.getByTestId("canvas-terminal-connect-terminal")).toContainText(
    "Connect terminal",
  );
  await page
    .getByTestId("canvas-terminal-status-block")
    .dispatchEvent("contextmenu");
  await page
    .getByRole("menu", { name: "Terminal label color" })
    .getByRole("menuitem", { name: "Set terminal label color Amber" })
    .click();
  // The label color tints the whole status block (no side-stripe accent since the
  // chrome cleanup); amber #dcb875 = srgb(0.863, 0.722, 0.459).
  await expect(page.getByTestId("canvas-terminal-status-block")).toHaveCSS(
    "background-image",
    /0\.86\d* 0\.72\d* 0\.4[56]\d*/,
  );
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await expect(
    page.locator('[data-pane-id="pane-color"].session-sidebar-row'),
  ).toHaveAttribute("data-panel-color", "#dcb875");

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: {
                  nodes: Array<{ id: string; labelColor?: string }>;
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        return store
          ?.getState()
          .canvasState.nodes.find((node) => node.id === "node-color")
          ?.labelColor;
      }),
    )
    .toBe("#dcb875");

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                tabs: Array<{ id: string; color?: string }>;
              };
            };
          }
        ).__termfleetWorkspaceStore;
        return store
          ?.getState()
          .tabs.find((tab) => tab.id === "tab-color")
          ?.color;
      }),
    )
    .toBe("#dcb875");

  await page.getByRole("button", { name: "Sessions", exact: true }).click();
  await expect(
    page.locator('[data-pane-id="pane-color"].session-sidebar-row'),
  ).toHaveAttribute("data-panel-color", "#dcb875");
});

test("high token pressure is unmistakable on the expanded map terminal header", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", {
    waitUntil: "domcontentloaded",
  });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { workspaceUiState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
      tabs: [
        {
          id: "tab-budget",
          title: "Token-heavy Codex chat",
          emoji: "[]",
          color: "#7aa2f7",
          groupId: null,
          initialCwd: "/tmp/termfleet-budget",
          terminals: [
            {
              id: "pty-budget",
              paneId: "pane-budget",
              cols: 80,
              rows: 24,
              status: "running",
              statusSummary: {
                task: "Updating labels and running focused tests",
                path: "termfleet",
                now: "Checking the interface",
                status: "working",
                provider: "codex",
                confidence: "high",
                budget: {
                  model: "gpt-5.6-sol",
                  reasoningEffort: "high",
                  contextTokens: 220_000,
                  contextWindow: 258_400,
                  rateLimitUsedPercent: 58,
                },
              },
            },
          ],
          splitLayout: { id: "pane-budget", type: "terminal" },
          activePaneId: "pane-budget",
        },
      ],
      activeTabId: "tab-budget",
      canvasState: {
        nodes: [
          {
            id: "node-budget",
            type: "terminal",
            title: "Token-heavy Codex chat",
            terminalTabId: "tab-budget",
            x: 100,
            y: 100,
            width: 820,
            height: 460,
          },
        ],
        selectedNodeId: "node-budget",
        selectedNodeIds: ["node-budget"],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  const warning = page.getByTestId("canvas-terminal-token-budget");
  await expect(warning).toBeVisible();
  await expect(warning).toContainText("Token budget");
  await expect(warning).toContainText("Sol");
  await expect(warning).toContainText("high");
  await expect(warning).toContainText("85%");
  await expect(warning).not.toContainText("Switch to Luna");
  const badgeFitsHeader = await warning.evaluate((element) => {
    const header = element.parentElement?.parentElement;
    if (!header) return false;
    const badgeBox = element.getBoundingClientRect();
    const headerBox = header.getBoundingClientRect();
    return (
      badgeBox.left >= headerBox.left &&
      badgeBox.right <= headerBox.right &&
      element.scrollWidth <= element.clientWidth
    );
  });
  expect(badgeFitsHeader).toBe(true);
  const details = page.getByTestId("token-budget-details");
  await warning.hover();
  await expect(details).toBeVisible();
  await page.locator("body").hover({ position: { x: 1, y: 1 } });
  await expect(details).toBeHidden();
  await warning.click();
  await expect(details).toBeVisible();
  await expect(details).toContainText("220K / 258K context");
  await expect(details).toContainText("high reasoning");
  await expect(details).toContainText("58% account budget");
  await expect(details).toContainText("Switch to Luna");
  await expect(details).toContainText("Confidence: medium");
  await expect(details).toContainText(
    "The current task looks clear and repeatable.",
  );
  await expect(details).toContainText("Minimal downside for clear work");
  await page.evaluate(() => {
    const runtime = window as typeof window & {
      __TAURI_INTERNALS__?: {
        invoke: (
          command: string,
          args?: Record<string, unknown>,
        ) => Promise<unknown>;
        transformCallback: () => number;
        unregisterCallback: () => void;
      };
      __modelPickerCalls?: Array<{
        command: string;
        args?: Record<string, unknown>;
      }>;
    };
    runtime.__modelPickerCalls = [];
    runtime.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        runtime.__modelPickerCalls?.push({ command, args });
        return null;
      },
      transformCallback: () => 1,
      unregisterCallback: () => undefined,
    };
  });
  await details.getByRole("button", { name: "Open model picker" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            window as typeof window & {
              __modelPickerCalls?: Array<{
                command: string;
                args?: Record<string, unknown>;
              }>;
            }
          ).__modelPickerCalls,
      ),
    )
    .toContainEqual({
      command: "daemon_write_session",
      args: {
        id: "terminal-tab-budget-pane-budget",
        data: "/model\r",
      },
    });
  await page.screenshot({
    path: "test-results/map-token-budget-critical.png",
  });
});

test("terminal map renaming uses in-app inputs and keeps linked tab titles in sync", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.prompt = () => {
      throw new Error("Terminal rename must not use window.prompt");
    };
  });
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { workspaceUiState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
        // The map's own card list shows while the left Map panel is folded (TF-052).
        primarySidebarCollapsed: true,
      },
      tabs: [
        {
          id: "tab-rename",
          title: "Old terminal name",
          emoji: "[]",
          color: "#7aa2f7",
          groupId: null,
          initialCwd: "/tmp/termfleet-rename",
          terminals: [
            {
              id: "pty-rename",
              paneId: "pane-rename",
              cols: 80,
              rows: 24,
              status: "running",
            },
          ],
          splitLayout: { id: "pane-rename", type: "terminal" },
          activePaneId: "pane-rename",
        },
      ],
      activeTabId: "tab-rename",
      canvasState: {
        nodes: [
          {
            id: "node-rename",
            type: "terminal",
            title: "Old terminal name",
            terminalTabId: "tab-rename",
            x: 100,
            y: 100,
            width: 820,
            height: 460,
          },
        ],
        selectedNodeId: "node-rename",
        selectedNodeIds: ["node-rename"],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  await page.getByTestId("canvas-terminal-status-block").dblclick();
  await page
    .getByTestId("canvas-terminal-rename-input")
    .fill("Map rename from card");
  await page.getByTestId("canvas-terminal-rename-input").press("Enter");

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                tabs: Array<{ id: string; title: string }>;
                canvasState: { nodes: Array<{ id: string; title: string }> };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const state = store?.getState();
        return {
          tabTitle: state?.tabs.find((tab) => tab.id === "tab-rename")?.title,
          nodeTitle: state?.canvasState.nodes.find(
            (node) => node.id === "node-rename",
          )?.title,
        };
      }),
    )
    .toEqual({
      tabTitle: "Map rename from card",
      nodeTitle: "Map rename from card",
    });

  await page.getByTestId("canvas-sidebar-node-row").dblclick();
  await page
    .getByTestId("canvas-sidebar-rename-input")
    .fill("Sidebar rename works");
  await page.getByTestId("canvas-sidebar-rename-input").press("Enter");

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                tabs: Array<{ id: string; title: string }>;
                canvasState: { nodes: Array<{ id: string; title: string }> };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const state = store?.getState();
        return {
          tabTitle: state?.tabs.find((tab) => tab.id === "tab-rename")?.title,
          nodeTitle: state?.canvasState.nodes.find(
            (node) => node.id === "node-rename",
          )?.title,
        };
      }),
    )
    .toEqual({
      tabTitle: "Sidebar rename works",
      nodeTitle: "Sidebar rename works",
    });
});

test("project emojis identify map terminals by path without using task colors", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { workspaceUiState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    const tab = (id: string, groupId: string, cwd: string, paneId: string) => ({
      id,
      title: "Terminal",
      emoji: "[]",
      color: "#7aa2f7",
      groupId,
      initialCwd: cwd,
      terminals: [
        { id: `pty-${id}`, paneId, cols: 80, rows: 24, status: "running" },
      ],
      splitLayout: { id: paneId, type: "terminal" },
      activePaneId: paneId,
    });
    const termfleet = {
      id: "group-termfleet",
      name: "termfleet",
      color: "#7aa2f7",
      emoji: "🧭",
      emojiSource: "user",
      projectRoot:
        "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
    };
    const docs = {
      id: "group-docs",
      name: "docs-site",
      color: "#9ece6a",
      emoji: "📝",
      emojiSource: "user",
      projectRoot:
        "/media/endlessblink/data/my-projects/ai-development/docs-site",
    };

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        canvasSidebarCollapsed: false,
        primarySidebarCollapsed: false,
        primarySidebarPanel: "map",
      },
      groups: [termfleet, docs],
      terminalGroups: [termfleet, docs],
      activeGroupFilter: null,
      activeGroupId: null,
      activeTabId: "tab-termfleet-a",
      tabs: [
        tab(
          "tab-termfleet-a",
          "group-termfleet",
          "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
          "pane-termfleet-a",
        ),
        tab(
          "tab-termfleet-b",
          "group-termfleet",
          "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
          "pane-termfleet-b",
        ),
        tab(
          "tab-docs",
          "group-docs",
          "/media/endlessblink/data/my-projects/ai-development/docs-site",
          "pane-docs",
        ),
      ],
      canvasState: {
        selectedNodeId: "node-termfleet-a",
        selectedNodeIds: ["node-termfleet-a"],
        viewport: { x: 0, y: 0, zoom: 0.42 },
        nodes: [
          {
            id: "node-termfleet-a",
            type: "terminal",
            title: "Terminal",
            terminalTabId: "tab-termfleet-a",
            terminalCwd:
              "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
            x: 0,
            y: 0,
            width: 820,
            height: 460,
          },
          {
            id: "node-termfleet-b",
            type: "terminal",
            title: "Terminal",
            terminalTabId: "tab-termfleet-b",
            terminalCwd:
              "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
            x: 860,
            y: 0,
            width: 820,
            height: 460,
          },
          {
            id: "node-docs",
            type: "terminal",
            title: "Terminal",
            terminalTabId: "tab-docs",
            terminalCwd:
              "/media/endlessblink/data/my-projects/ai-development/docs-site",
            x: 1720,
            y: 0,
            width: 820,
            height: 460,
          },
        ],
      },
    });
  });

  await expect(
    page.getByTestId("canvas-terminal-project-emoji").filter({ hasText: "🧭" }),
  ).toHaveCount(2);
  await expect(
    page.getByTestId("canvas-terminal-project-emoji").filter({ hasText: "📝" }),
  ).toHaveCount(1);
  await expect(
    page.getByTestId("canvas-terminal-project-emoji-zoom"),
  ).toHaveCount(3);
  await expect(
    page.getByTestId("map-node-project-emoji").filter({ hasText: "🧭" }),
  ).toHaveCount(2);

  // The project emoji is a row action, revealed on hover or focus (quiet look).
  const emojiButton = page
    .getByTestId("map-node-project-emoji")
    .filter({ hasText: "🧭" })
    .first();
  await emojiButton.locator("xpath=ancestor::*[contains(@class,'workspace-sidebar-row')][1]").hover();
  await emojiButton.click();
  // Full emoji picker: search by emoji name and pick from the searchable grid.
  await page
    .getByTestId("project-emoji-picker")
    .getByLabel("Search emoji")
    .fill("rocket");
  await page
    .getByTestId("project-emoji-picker")
    .getByRole("option", { name: "rocket", exact: true })
    .click();
  // The project menu now opens beside the row's action, over the map: close it
  // (any press outside it does) before opening the card's own menu.
  await page.mouse.click(640, 712);
  await expect(
    page.getByTestId("canvas-terminal-project-emoji").filter({ hasText: "🚀" }),
  ).toHaveCount(2);
  await expect(
    page.getByTestId("canvas-terminal-project-emoji").filter({ hasText: "📝" }),
  ).toHaveCount(1);
  await expect(
    page.getByTestId("map-node-project-emoji").filter({ hasText: "🚀" }),
  ).toHaveCount(2);

  await page
    .getByTestId("canvas-terminal-status-block")
    .first()
    .dispatchEvent("contextmenu");
  await page
    .getByRole("menu", { name: "Terminal label color" })
    .getByRole("menuitem", { name: "Set terminal label color Amber" })
    .click();
  await expect(
    page.getByTestId("canvas-terminal-project-emoji").filter({ hasText: "🚀" }),
  ).toHaveCount(2);
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                groups: Array<{ id: string; emoji?: string }>;
                canvasState: {
                  nodes: Array<{ id: string; labelColor?: string }>;
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const state = store?.getState();
        return {
          emoji: state?.groups.find((group) => group.id === "group-termfleet")
            ?.emoji,
          labelColor: state?.canvasState.nodes.find(
            (node) => node.id === "node-termfleet-a",
          )?.labelColor,
        };
      }),
    )
    .toEqual({ emoji: "🚀", labelColor: "#dcb875" });
});

test("shift-drag box-selects terminals while regular and middle drags pan the map", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { workspaceUiState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    const terminalTab = (id: string, title: string) => ({
      id,
      title,
      emoji: "[]",
      color: "#7aa2f7",
      groupId: null,
      initialCwd: `/tmp/${id}`,
      terminals: [
        {
          id: `pty-${id}`,
          paneId: `pane-${id}`,
          cols: 80,
          rows: 24,
          status: "running",
        },
      ],
      splitLayout: { id: `pane-${id}`, type: "terminal" },
      activePaneId: `pane-${id}`,
    });

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
      tabs: [
        terminalTab("tab-one", "Build one"),
        terminalTab("tab-two", "Build two"),
        terminalTab("tab-three", "Build three"),
      ],
      activeTabId: "tab-one",
      canvasState: {
        nodes: [
          {
            id: "node-one",
            type: "terminal",
            title: "Build one",
            terminalTabId: "tab-one",
            x: 40,
            y: 80,
            width: 820,
            height: 460,
          },
          {
            id: "node-two",
            type: "terminal",
            title: "Build two",
            terminalTabId: "tab-two",
            x: 920,
            y: 80,
            width: 820,
            height: 460,
          },
          {
            id: "node-three",
            type: "terminal",
            title: "Build three",
            terminalTabId: "tab-three",
            x: 1840,
            y: 80,
            width: 820,
            height: 460,
          },
        ],
        selectedNodeId: null,
        selectedNodeIds: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  const shellBox = await page
    .locator("[data-magic-canvas-shell]")
    .boundingBox();
  if (!shellBox) throw new Error("Map shell not found");

  await page.mouse.move(shellBox.x + 20, shellBox.y + 650);
  await page.mouse.down();
  await page.mouse.move(shellBox.x + 140, shellBox.y + 610, { steps: 4 });
  await page.mouse.up();

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: {
                  selectedNodeIds?: string[];
                  viewport: { x: number; y: number };
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const state = store?.getState().canvasState;
        return `${state?.viewport.x}:${state?.viewport.y}`;
      }),
    )
    .toBe("120:-40");

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { canvasState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    store.setState({
      canvasState: {
        ...store.getState().canvasState,
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  await page.mouse.move(shellBox.x + 20, shellBox.y + 650);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(shellBox.x + 95, shellBox.y + 580, { steps: 4 });
  await page.mouse.up({ button: "middle" });

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: {
                  selectedNodeIds?: string[];
                  viewport: { x: number; y: number };
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const state = store?.getState().canvasState;
        return `${state?.viewport.x}:${state?.viewport.y}`;
      }),
    )
    .toBe("75:-70");

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { canvasState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    store.setState({
      canvasState: {
        ...store.getState().canvasState,
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  await page.mouse.move(shellBox.x + 20, shellBox.y + 650);
  await page.keyboard.down("Shift");
  await page.mouse.down();
  await page.mouse.move(shellBox.x + 1780, shellBox.y + 40, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Shift");

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => { canvasState: { selectedNodeIds?: string[] } };
            };
          }
        ).__termfleetWorkspaceStore;
        return store?.getState().canvasState.selectedNodeIds?.sort().join(",");
      }),
    )
    .toBe("node-one,node-two");

  const firstNode = page.locator(
    "[data-magic-canvas-shell] [data-node-id='node-one'] [data-testid='canvas-terminal-node-header']",
  );
  const firstBox = await firstNode.boundingBox();
  if (!firstBox) throw new Error("Selected node header not found");
  await page.mouse.move(firstBox.x + 24, firstBox.y + 18);
  await page.mouse.down();
  await page.mouse.move(firstBox.x + 140, firstBox.y + 54, { steps: 4 });
  await page.mouse.up();

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: {
                  nodes: Array<{ id: string; x: number; y: number }>;
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const nodes = store?.getState().canvasState.nodes ?? [];
        return nodes
          .map((node) => `${node.id}:${node.x}:${node.y}`)
          .sort()
          .join("|");
      }),
    )
    .toBe("node-one:156:116|node-three:1840:80|node-two:1036:116");

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { canvasState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    store.setState({
      canvasState: {
        ...store.getState().canvasState,
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  const movedBox = await firstNode.boundingBox();
  if (!movedBox) throw new Error("Moved selected node header not found");
  await page.mouse.move(movedBox.x + 24, movedBox.y + 18);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(movedBox.x + 104, movedBox.y - 42, { steps: 4 });
  await page.mouse.up({ button: "middle" });

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: {
                  viewport: { x: number; y: number };
                  nodes: Array<{ id: string; x: number; y: number }>;
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const state = store?.getState().canvasState;
        const nodes = state?.nodes
          .map((node) => `${node.id}:${node.x}:${node.y}`)
          .sort()
          .join("|");
        return `${state?.viewport.x}:${state?.viewport.y}|${nodes}`;
      }),
    )
    .toBe("80:-60|node-one:156:116|node-three:1840:80|node-two:1036:116");

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => { canvasState: { selectedNodeIds?: string[] } };
            };
          }
        ).__termfleetWorkspaceStore;
        return store?.getState().canvasState.selectedNodeIds?.sort().join(",");
      }),
    )
    .toBe("node-one,node-two");

  await page.mouse.click(shellBox.x + 20, shellBox.y + 650);

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: {
                  selectedNodeId: string | null;
                  selectedNodeIds?: string[];
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const state = store?.getState().canvasState;
        return `${state?.selectedNodeId ?? ""}|${state?.selectedNodeIds?.join(",") ?? ""}`;
      }),
    )
    .toBe("|");
});

test("clicking a selected external page header clears its map selection", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { workspaceUiState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
      canvasState: {
        nodes: [
          {
            id: "node-external-page",
            type: "preview",
            title: "External page",
            previewUrl: "http://127.0.0.1:43210/",
            x: 80,
            y: 100,
            width: 620,
            height: 420,
          },
        ],
        selectedNodeId: "node-external-page",
        selectedNodeIds: ["node-external-page"],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  await page.getByTestId("canvas-node-header").click();

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: {
                  selectedNodeId: string | null;
                  selectedNodeIds?: string[];
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const state = store?.getState().canvasState;
        return `${state?.selectedNodeId ?? ""}|${state?.selectedNodeIds?.join(",") ?? ""}`;
      }),
    )
    .toBe("|");

  await expect(
    page.locator('[data-node-id="node-external-page"]'),
  ).toBeVisible();
  await page.locator('[data-node-id="node-external-page"]').screenshot({
    path: test.info().outputPath("external-page-deselected.png"),
  });
});

test("map remains lightweight with more than 100 terminal nodes at overview zoom", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { workspaceUiState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    const tabs = Array.from({ length: 120 }, (_, index) => ({
      id: `tab-${index}`,
      title: `Fleet ${index + 1}`,
      emoji: "[]",
      color: "#7aa2f7",
      groupId: null,
      initialCwd: `/tmp/fleet-${index}`,
      terminals: [
        {
          id: `pty-${index}`,
          paneId: `pane-${index}`,
          cols: 80,
          rows: 24,
          status: "running",
        },
      ],
      splitLayout: { id: `pane-${index}`, type: "terminal" },
      activePaneId: `pane-${index}`,
    }));

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
      tabs,
      activeTabId: "tab-0",
      canvasState: {
        nodes: tabs.map((tab, index) => ({
          id: `node-${index}`,
          type: "terminal",
          title: tab.title,
          terminalTabId: tab.id,
          x: (index % 12) * 860,
          y: Math.floor(index / 12) * 500,
          width: 820,
          height: 460,
        })),
        selectedNodeId: "node-0",
        selectedNodeIds: ["node-0"],
        viewport: { x: 0, y: 0, zoom: 0.45 },
      },
    });
  });

  await expect(page.getByTestId("canvas-terminal-status-block")).toHaveCount(
    120,
  );
  await expect(page.locator(".terminal-container")).toHaveCount(0);
});

test("selected default-size map terminal does not resize itself on click", async ({
  page,
}) => {
  const source = mapSource();
  expect(source).not.toContain("READABLE_LIVE_TERMINAL_SIZE");

  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { workspaceUiState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
      tabs: [
        {
          id: "tab-live-default",
          title: "Default live terminal",
          emoji: "[]",
          color: "#7aa2f7",
          groupId: null,
          initialCwd: "/tmp/termfleet-live-default",
          terminals: [
            {
              id: "pty-live-default",
              paneId: "pane-live-default",
              cols: 80,
              rows: 24,
              status: "running",
            },
          ],
          splitLayout: { id: "pane-live-default", type: "terminal" },
          activePaneId: "pane-live-default",
        },
      ],
      activeTabId: "tab-live-default",
      canvasState: {
        nodes: [
          {
            id: "node-live-default",
            type: "terminal",
            title: "Default live terminal",
            terminalTabId: "tab-live-default",
            x: 80,
            y: 80,
            width: 820,
            height: 460,
          },
        ],
        selectedNodeId: "node-live-default",
        selectedNodeIds: ["node-live-default"],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  await expect(
    page.locator(
      "[data-testid='canvas-terminal-live-overlay'] .terminal-container",
    ),
  ).toBeVisible();
  await expect(
    page.locator(
      "[data-testid='canvas-terminal-node'] [data-testid='canvas-terminal-overlay-placeholder']",
    ),
  ).toBeVisible();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const container = document.querySelector(
          "[data-testid='canvas-terminal-live-overlay'] .terminal-container",
        );
        const terminalShell = document.querySelector(
          "[data-testid='canvas-terminal-live-overlay'] .terminal-block-shell",
        );
        const xtermScreen = document.querySelector(
          "[data-testid='canvas-terminal-live-overlay'] .xterm-screen",
        );
        const containerRect = container?.getBoundingClientRect();
        const shellRect = terminalShell?.getBoundingClientRect();
        const screenRect = xtermScreen?.getBoundingClientRect();
        return {
          containerHeight: Math.round(containerRect?.height ?? 0),
          shellHeight: Math.round(shellRect?.height ?? 0),
          screenHeight: Math.round(screenRect?.height ?? 0),
        };
      }),
    )
    .toMatchObject({
      containerHeight: expect.any(Number),
      shellHeight: expect.any(Number),
      screenHeight: expect.any(Number),
    });

  const dimensions = await page.evaluate(() => {
    const node = document.querySelector("[data-testid='canvas-terminal-node']");
    const content = document.querySelector(
      "[data-testid='canvas-terminal-task-content']",
    );
    const overlay = document.querySelector(
      "[data-testid='canvas-terminal-live-overlay']",
    );
    const container = document.querySelector(
      "[data-testid='canvas-terminal-live-overlay'] .terminal-container",
    );
    const terminalShell = document.querySelector(
      "[data-testid='canvas-terminal-live-overlay'] .terminal-block-shell",
    );
    const xtermScreen = document.querySelector(
      "[data-testid='canvas-terminal-live-overlay'] .xterm-screen",
    );
    const contentRect = content?.getBoundingClientRect();
    const overlayRect = overlay?.getBoundingClientRect();
    return {
      nodeWidth: Math.round(node?.getBoundingClientRect().width ?? 0),
      nodeHeight: Math.round(node?.getBoundingClientRect().height ?? 0),
      overlayLeftDelta: Math.round(
        Math.abs((overlayRect?.left ?? 0) - (contentRect?.left ?? 0)),
      ),
      overlayTopDelta: Math.round(
        Math.abs((overlayRect?.top ?? 0) - (contentRect?.top ?? 0)),
      ),
      overlayWidthDelta: Math.round(
        Math.abs((overlayRect?.width ?? 0) - (contentRect?.width ?? 0)),
      ),
      overlayHeightDelta: Math.round(
        Math.abs((overlayRect?.height ?? 0) - (contentRect?.height ?? 0)),
      ),
      containerHeight: Math.round(
        container?.getBoundingClientRect().height ?? 0,
      ),
      shellHeight: Math.round(
        terminalShell?.getBoundingClientRect().height ?? 0,
      ),
      screenHeight: Math.round(
        xtermScreen?.getBoundingClientRect().height ?? 0,
      ),
    };
  });
  expect(dimensions.nodeWidth).toBe(820);
  expect(dimensions.nodeHeight).toBe(460);
  expect(dimensions.overlayLeftDelta).toBeLessThanOrEqual(2);
  expect(dimensions.overlayTopDelta).toBeLessThanOrEqual(2);
  expect(dimensions.overlayWidthDelta).toBeLessThanOrEqual(2);
  expect(dimensions.overlayHeightDelta).toBeLessThanOrEqual(2);
  expect(dimensions.containerHeight).toBeGreaterThanOrEqual(260);
  expect(dimensions.shellHeight).toBeGreaterThanOrEqual(260);
  expect(dimensions.screenHeight).toBeGreaterThanOrEqual(220);
});

test("manual-sized selected live terminal is not reset to the readable default", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { workspaceUiState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
      tabs: [
        {
          id: "tab-user-sized",
          title: "User sized terminal",
          emoji: "[]",
          color: "#7aa2f7",
          groupId: null,
          initialCwd: "/tmp/termfleet-user-sized",
          terminals: [
            {
              id: "pty-user-sized",
              paneId: "pane-user-sized",
              cols: 80,
              rows: 24,
              status: "running",
            },
          ],
          splitLayout: { id: "pane-user-sized", type: "terminal" },
          activePaneId: "pane-user-sized",
        },
      ],
      activeTabId: "tab-user-sized",
      canvasState: {
        nodes: [
          {
            id: "node-user-sized",
            type: "terminal",
            title: "User sized terminal",
            terminalTabId: "tab-user-sized",
            x: 80,
            y: 80,
            width: 820,
            height: 460,
            userSized: true,
          },
        ],
        selectedNodeId: "node-user-sized",
        selectedNodeIds: ["node-user-sized"],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  await expect(
    page.locator(
      "[data-testid='canvas-terminal-live-overlay'] .terminal-container",
    ),
  ).toBeVisible();
  await expect(
    page.locator(
      "[data-testid='canvas-terminal-node'] [data-testid='canvas-terminal-overlay-placeholder']",
    ),
  ).toBeVisible();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const node = document.querySelector(
          "[data-testid='canvas-terminal-node']",
        );
        return {
          width: Math.round(node?.getBoundingClientRect().width ?? 0),
          height: Math.round(node?.getBoundingClientRect().height ?? 0),
        };
      }),
    )
    .toEqual({ width: 820, height: 460 });
});

test("readable map mounts only the primary live terminal renderer", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { workspaceUiState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    const tabs = Array.from({ length: 6 }, (_, index) => ({
      id: `tab-readable-${index}`,
      title: `Readable ${index}`,
      emoji: "[]",
      color: "#7aa2f7",
      groupId: null,
      initialCwd: `/tmp/termfleet-readable-${index}`,
      terminals: [
        {
          id: `pty-readable-${index}`,
          paneId: `pane-readable-${index}`,
          cols: 80,
          rows: 24,
          status: "reconnected",
        },
      ],
      splitLayout: { id: `pane-readable-${index}`, type: "terminal" },
      activePaneId: `pane-readable-${index}`,
    }));

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
      tabs,
      activeTabId: "tab-readable-0",
      canvasState: {
        nodes: tabs.map((tab, index) => ({
          id: `node-readable-${index}`,
          type: "terminal",
          title: `Readable ${index}`,
          terminalTabId: tab.id,
          terminalPtyId: `pty-readable-${index}`,
          linkedTerminalPaneId: `pane-readable-${index}`,
          x: 80 + index * 140,
          y: 80,
          width: 820,
          height: 460,
        })),
        selectedNodeId: "node-readable-0",
        selectedNodeIds: ["node-readable-0"],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  await expect(
    page.locator("[data-testid='canvas-terminal-node']"),
  ).toHaveCount(6);
  await expect(page.getByTestId("canvas-terminal-live-overlay")).toHaveCount(1);
  await expect(
    page.locator(
      "[data-testid='canvas-terminal-live-overlay'] .terminal-container",
    ),
  ).toHaveCount(1);
  await expect(
    page.locator(
      "[data-testid='canvas-terminal-node'] [data-testid='canvas-terminal-overlay-placeholder']",
    ),
  ).toHaveCount(1);
  await expect(
    page.locator("[data-magic-canvas-shell] .terminal-container"),
  ).toHaveCount(1);
});

test("status bar summarizes durable terminal recovery states", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            workspaceUiState: Record<string, unknown>;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    const terminalTab = (id: string, status: string, title = "Terminal") => ({
      id,
      title,
      emoji: "[]",
      color: "#7aa2f7",
      groupId: null,
      initialCwd: `/tmp/${id}`,
      terminals: [
        {
          id: `pty-${id}`,
          paneId: `pane-${id}`,
          cols: 80,
          rows: 24,
          status,
          lastError: status === "failed" ? "daemon write failed" : undefined,
        },
      ],
      splitLayout: { id: `pane-${id}`, type: "terminal" },
      activePaneId: `pane-${id}`,
    });

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "split",
        primarySidebarCollapsed: false,
        primarySidebarPanel: "sessions",
      },
      tabs: [
        terminalTab("running", "running", "Running shell"),
        terminalTab("reconnected", "reconnected", "Restored shell"),
        terminalTab("stale", "stale", "Stale shell"),
        terminalTab("failed", "failed", "Failed shell"),
        terminalTab("exited", "exited", "Closed shell"),
      ],
      activeTabId: "running",
      activeTerminalId: "pty-running",
    });
  });

  await expect(page.getByTestId("statusbar-recovery-summary")).toContainText(
    "1 reconnected",
  );
  await expect(page.getByTestId("statusbar-recovery-summary")).toContainText(
    "1 stale",
  );
  await expect(page.getByTestId("statusbar-recovery-summary")).toContainText(
    "1 failed",
  );
  await expect(page.getByTestId("statusbar-recovery-summary")).toContainText(
    "1 exited",
  );
  await expect(page.getByText("2 ptys")).toBeVisible();
});

test("split terminal body fills the available pane height", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { workspaceUiState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "split",
        primarySidebarCollapsed: false,
        primarySidebarPanel: "sessions",
      },
      tabs: [
        {
          id: "tab-fill",
          title: "Tall terminal",
          emoji: "[]",
          color: "#7aa2f7",
          groupId: null,
          initialCwd: "/tmp/termfleet-fill",
          terminals: [
            {
              id: "pty-fill",
              paneId: "pane-fill",
              cols: 80,
              rows: 24,
              status: "running",
            },
          ],
          splitLayout: {
            id: "pane-fill",
            type: "terminal",
            cwd: "/tmp/termfleet-fill",
          },
          activePaneId: "pane-fill",
        },
      ],
      activeTabId: "tab-fill",
      activeTerminalId: "pty-fill",
    });
  });

  await expect(page.locator(".terminal-pane-frame")).toBeVisible();
  await expect(
    page.locator(".terminal-pane-frame .terminal-container"),
  ).toBeVisible();

  const dimensions = await page.evaluate(() => {
    const pane = document.querySelector(".terminal-pane-frame");
    const container = document.querySelector(
      ".terminal-pane-frame .terminal-container",
    );
    const paneRect = pane?.getBoundingClientRect();
    const containerRect = container?.getBoundingClientRect();
    return {
      paneHeight: Math.round(paneRect?.height ?? 0),
      containerHeight: Math.round(containerRect?.height ?? 0),
      containerBottomGap: Math.round(
        (paneRect?.bottom ?? 0) - (containerRect?.bottom ?? 0),
      ),
      containerTopGap: Math.round(
        (containerRect?.top ?? 0) - (paneRect?.top ?? 0),
      ),
    };
  });

  expect(dimensions.paneHeight).toBeGreaterThan(500);
  expect(dimensions.containerHeight).toBeGreaterThan(
    dimensions.paneHeight - 96,
  );
  expect(dimensions.containerBottomGap).toBeLessThanOrEqual(2);
  expect(dimensions.containerTopGap).toBeGreaterThanOrEqual(20);
});

// The map card's expandable task COLUMN was retired when the card became the
// agent mission panel (see "agent-cockpit-panel" below). The docked task list
// with its rail now lives in the split pane and is covered by
// agent-workstream.spec.ts ("split-agent-task-sidebar" / "split-agent-task-rail").
test("map notes can be edited without dragging the canvas", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.getByLabel("Add note").click();
  const editor = page.getByTestId("canvas-note-editor").last();
  await editor.fill("Check failing build, capture blocker, then re-run proof.");
  await expect(editor).toHaveValue(
    "Check failing build, capture blocker, then re-run proof.",
  );

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: {
                  viewport: { x: number; y: number };
                  nodes: Array<{
                    type: string;
                    title: string;
                    content?: string;
                  }>;
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const state = store?.getState().canvasState;
        const note = state?.nodes.find(
          (candidate) =>
            candidate.type === "note" && candidate.title === "Run note",
        );
        return note
          ? `${state?.viewport.x}:${state?.viewport.y}:${note.content}`
          : null;
      }),
    )
    .toBe("0:0:Check failing build, capture blocker, then re-run proof.");
});

test("workspace store supports multi-select canvas movement and label colors", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");

  const result = await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            activeTabId: string | null;
            canvasState: {
              selectedNodeId: string | null;
              selectedNodeIds?: string[];
              nodes: Array<{
                id: string;
                type: string;
                title: string;
                x: number;
                y: number;
                labelColor?: string;
                terminalTabId?: string;
              }>;
            };
            addCanvasNode: (node: {
              id: string;
              type: string;
              title: string;
              x: number;
              y: number;
              width: number;
              height: number;
              labelColor?: string;
              terminalTabId?: string;
            }) => void;
            selectCanvasNodes: (ids: string[]) => void;
            moveCanvasNodes: (
              ids: string[],
              delta: { x: number; y: number },
            ) => void;
            removeCanvasNode: (id: string) => void;
          };
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    state.addCanvasNode({
      id: "node-a",
      type: "note",
      title: "A",
      x: 10,
      y: 20,
      width: 220,
      height: 120,
      labelColor: "#7dbac3",
    });
    state.addCanvasNode({
      id: "node-b",
      type: "terminal",
      title: "B",
      x: 100,
      y: 200,
      width: 820,
      height: 460,
      terminalTabId: "missing-tab",
      labelColor: "#dcb875",
    });
    state.selectCanvasNodes(["node-b", "node-a", "missing-node"]);
    state.moveCanvasNodes(["node-a", "node-b"], { x: 3.4, y: -2.6 });
    const moved = store.getState().canvasState;
    state.removeCanvasNode("node-b");
    const afterRemove = store.getState().canvasState;
    return {
      selectedNodeId: moved.selectedNodeId,
      selectedNodeIds: moved.selectedNodeIds,
      nodes: moved.nodes
        .filter((node) => node.id === "node-a" || node.id === "node-b")
        .map((node) => ({
          id: node.id,
          x: node.x,
          y: node.y,
          labelColor: node.labelColor,
        })),
      afterRemoveSelectedNodeId: afterRemove.selectedNodeId,
      afterRemoveSelectedNodeIds: afterRemove.selectedNodeIds,
    };
  });

  expect(result.selectedNodeId).toBe("node-b");
  expect(result.selectedNodeIds).toEqual(["node-b", "node-a"]);
  expect(result.nodes).toEqual(
    expect.arrayContaining([
      { id: "node-a", x: 13, y: 17, labelColor: "#7dbac3" },
      { id: "node-b", x: 103, y: 197, labelColor: "#dcb875" },
    ]),
  );
  expect(result.afterRemoveSelectedNodeId).toBe("node-a");
  expect(result.afterRemoveSelectedNodeIds).toEqual(["node-a"]);
});

test("workspace store renames terminal map nodes and their linked tabs together", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");

  const result = await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            activeTabId: string | null;
            tabs: Array<{ id: string; title: string }>;
            canvasState: {
              nodes: Array<{
                id: string;
                type: string;
                title: string;
                terminalTabId?: string;
              }>;
            };
            addCanvasNode: (node: {
              id: string;
              type: string;
              title: string;
              x: number;
              y: number;
              width: number;
              height: number;
              terminalTabId?: string;
            }) => void;
            renameCanvasNode: (id: string, title: string) => void;
          };
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    const activeTabId = state.activeTabId;
    if (!activeTabId) throw new Error("No active tab to link");

    state.addCanvasNode({
      id: "terminal-rename-node",
      type: "terminal",
      title: "Old terminal title",
      x: 100,
      y: 140,
      width: 820,
      height: 460,
      terminalTabId: activeTabId,
    });
    state.renameCanvasNode("terminal-rename-node", "  Build monitor  ");
    state.renameCanvasNode("terminal-rename-node", "   ");

    const next = store.getState();
    return {
      nodeTitle: next.canvasState.nodes.find(
        (node) => node.id === "terminal-rename-node",
      )?.title,
      tabTitle: next.tabs.find((tab) => tab.id === activeTabId)?.title,
    };
  });

  expect(result).toEqual({
    nodeTitle: "Build monitor",
    tabTitle: "Build monitor",
  });
});

test("Ctrl+Z restores the last closed terminal map session from app chrome", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");

  await page.evaluate(async () => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            closeTerminalSession: (id: string) => Promise<void>;
            workspaceUiState: Record<string, unknown>;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
      tabs: [
        {
          id: "tab-undo",
          title: "Undo build",
          emoji: "[]",
          color: "#7aa2f7",
          groupId: null,
          initialCwd: "/tmp/undo-build",
          terminals: [
            {
              id: "pty-undo",
              paneId: "pane-undo",
              cols: 80,
              rows: 24,
              status: "running",
            },
          ],
          splitLayout: {
            id: "pane-undo",
            type: "terminal",
            cwd: "/tmp/undo-build",
          },
          activePaneId: "pane-undo",
        },
      ],
      activeTabId: "tab-undo",
      activeTerminalId: "pty-undo",
      canvasState: {
        nodes: [
          {
            id: "node-undo",
            type: "terminal",
            title: "Undo build",
            terminalTabId: "tab-undo",
            terminalCwd: "/tmp/undo-build",
            x: 320,
            y: 180,
            width: 820,
            height: 460,
            labelColor: "#dcb875",
            taskBinding: { taskId: "TC-029", planPath: "MASTER_PLAN.md" },
          },
        ],
        selectedNodeId: "node-undo",
        selectedNodeIds: ["node-undo"],
        viewport: { x: 12, y: 24, zoom: 0.8 },
      },
    });

    await store.getState().closeTerminalSession("tab-undo");
  });

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                tabs: Array<{ id: string }>;
                canvasState: { nodes: Array<{ id: string }> };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const state = store?.getState();
        return `${state?.tabs.some((tab) => tab.id === "tab-undo")}:${state?.canvasState.nodes.some((node) => node.id === "node-undo")}`;
      }),
    )
    .toBe("false:false");

  await page.evaluate(async () => {
    const { TERMINAL_INPUT_CLASS } = await import("/src/lib/terminalFocus.ts");
    const input = document.createElement("textarea");
    input.className = TERMINAL_INPUT_CLASS;
    document.body.appendChild(input);
    input.focus();
  });
  await page.evaluate(async () => {
    const { TERMINAL_INPUT_CLASS } = await import("/src/lib/terminalFocus.ts");
    const input = document.createElement("textarea");
    input.className = TERMINAL_INPUT_CLASS;
    document.body.appendChild(input);
    input.focus();
  });
  await page.evaluate(async () => {
    const { TERMINAL_INPUT_CLASS } = await import("/src/lib/terminalFocus.ts");
    const input = document.createElement("textarea");
    input.className = TERMINAL_INPUT_CLASS;
    document.body.appendChild(input);
    input.focus();
  });
  await page.keyboard.press("Control+Z");

  const restored = await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            activeTabId: string | null;
            activeTerminalId: string | null;
            tabs: Array<{
              id: string;
              title: string;
              initialCwd?: string;
              terminals: Array<unknown>;
            }>;
            canvasState: {
              selectedNodeId: string | null;
              selectedNodeIds?: string[];
              nodes: Array<{
                id: string;
                terminalTabId?: string;
                x: number;
                y: number;
                labelColor?: string;
                taskBinding?: { taskId: string };
              }>;
            };
          };
        };
      }
    ).__termfleetWorkspaceStore;
    const state = store?.getState();
    const tab = state?.tabs.find((candidate) => candidate.id === "tab-undo");
    const node = state?.canvasState.nodes.find(
      (candidate) => candidate.id === "node-undo",
    );
    return {
      activeTabId: state?.activeTabId,
      activeTerminalId: state?.activeTerminalId,
      tab,
      node,
      selectedNodeId: state?.canvasState.selectedNodeId,
      selectedNodeIds: state?.canvasState.selectedNodeIds,
    };
  });

  expect(restored.activeTabId).toBe("tab-undo");
  expect(restored.activeTerminalId).toBeNull();
  expect(restored.tab).toMatchObject({
    id: "tab-undo",
    title: "Undo build",
    initialCwd: "/tmp/undo-build",
    terminals: [],
  });
  expect(restored.node).toMatchObject({
    id: "node-undo",
    terminalTabId: "tab-undo",
    x: 320,
    y: 180,
    labelColor: "#dcb875",
    taskBinding: { taskId: "TC-029" },
  });
  expect(restored.selectedNodeId).toBe("node-undo");
  expect(restored.selectedNodeIds).toEqual(["node-undo"]);
});

test("Delete closes the selected terminal map node and Ctrl+Z restores it", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => { workspaceUiState: Record<string, unknown> };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
      tabs: [
        {
          id: "tab-delete",
          title: "Delete me",
          emoji: "[]",
          color: "#7aa2f7",
          groupId: null,
          initialCwd: "/tmp/delete-me",
          terminals: [
            {
              id: "pty-delete",
              paneId: "pane-delete",
              cols: 80,
              rows: 24,
              status: "running",
            },
          ],
          splitLayout: {
            id: "pane-delete",
            type: "terminal",
            cwd: "/tmp/delete-me",
          },
          activePaneId: "pane-delete",
        },
      ],
      activeTabId: "tab-delete",
      activeTerminalId: "pty-delete",
      canvasState: {
        nodes: [
          {
            id: "node-delete",
            type: "terminal",
            title: "Delete me",
            terminalTabId: "tab-delete",
            terminalCwd: "/tmp/delete-me",
            x: 220,
            y: 140,
            width: 820,
            height: 460,
            labelColor: "#7dbac3",
          },
        ],
        selectedNodeId: "node-delete",
        selectedNodeIds: ["node-delete"],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
  });

  await expect(
    page.locator(
      "[data-testid='canvas-terminal-node'][data-node-id='node-delete']",
    ),
  ).toBeVisible();
  await page.locator("[data-magic-canvas-shell]").focus();
  await page.keyboard.press("Delete");

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                tabs: Array<{ id: string }>;
                canvasState: { nodes: Array<{ id: string }> };
                recentlyClosed: Array<{ tab: { id: string } }>;
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const state = store?.getState();
        return [
          state?.tabs.some((tab) => tab.id === "tab-delete"),
          state?.canvasState.nodes.some((node) => node.id === "node-delete"),
          state?.recentlyClosed[0]?.tab.id,
        ].join(":");
      }),
    )
    .toBe("false:false:tab-delete");

  await page.evaluate(async () => {
    const { TERMINAL_INPUT_CLASS } = await import("/src/lib/terminalFocus.ts");
    const input = document.createElement("textarea");
    input.className = TERMINAL_INPUT_CLASS;
    document.body.appendChild(input);
    input.focus();
  });
  await page.keyboard.press("Control+Z");

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => { activeTabId: string | null };
            };
          }
        ).__termfleetWorkspaceStore;
        return store?.getState().activeTabId;
      }),
    )
    .toBe("tab-delete");

  const restored = await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            activeTabId: string | null;
            tabs: Array<{
              id: string;
              title: string;
              terminals: Array<unknown>;
              initialCwd?: string;
            }>;
            canvasState: {
              selectedNodeId: string | null;
              selectedNodeIds?: string[];
              nodes: Array<{
                id: string;
                terminalTabId?: string;
                x: number;
                y: number;
                labelColor?: string;
              }>;
            };
          };
        };
      }
    ).__termfleetWorkspaceStore;
    const state = store?.getState();
    return {
      activeTabId: state?.activeTabId,
      tab: state?.tabs.find((tab) => tab.id === "tab-delete"),
      node: state?.canvasState.nodes.find((node) => node.id === "node-delete"),
      selectedNodeId: state?.canvasState.selectedNodeId,
      selectedNodeIds: state?.canvasState.selectedNodeIds,
    };
  });

  expect(restored.activeTabId).toBe("tab-delete");
  expect(restored.tab).toMatchObject({
    id: "tab-delete",
    title: "Delete me",
    initialCwd: "/tmp/delete-me",
  });
  if (restored.tab?.terminals.length) {
    expect(restored.tab.terminals[0]).toMatchObject({
      paneId: "pane-delete",
      status: "reconnected",
    });
  }
  expect(restored.node).toMatchObject({
    id: "node-delete",
    terminalTabId: "tab-delete",
    x: 220,
    y: 140,
    labelColor: "#7dbac3",
  });
  expect(restored.selectedNodeId).toBe("node-delete");
  expect(restored.selectedNodeIds).toEqual(["node-delete"]);
});

test("closing a localhost preview pane never removes the linked terminal", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");

  const result = await page.evaluate(async () => {
    const { closeActivePane } = await import("/src/stores/workspace.ts");
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            setActivePane: (tabId: string, paneId: string) => void;
            workspaceUiState: Record<string, unknown>;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
      tabs: [
        {
          id: "tab-preview-safe",
          title: "Preview owner",
          emoji: "[]",
          color: "#7aa2f7",
          groupId: null,
          initialCwd: "/tmp/preview-safe",
          terminals: [
            {
              id: "pty-preview-owner",
              paneId: "pane-terminal",
              cols: 80,
              rows: 24,
              status: "running",
              previewUrl: "http://127.0.0.1:43210",
            },
          ],
          splitLayout: {
            id: "split-root",
            type: "split",
            direction: "horizontal",
            sizes: [50, 50],
            children: [
              {
                id: "pane-terminal",
                type: "terminal",
                cwd: "/tmp/preview-safe",
              },
              {
                id: "pane-preview",
                type: "preview",
                previewUrl: "http://127.0.0.1:43210",
                linkedTerminalPaneId: "pane-terminal",
              },
            ],
          },
          activePaneId: "pane-preview",
        },
      ],
      activeTabId: "tab-preview-safe",
      activeTerminalId: "pty-preview-owner",
      canvasState: {
        nodes: [
          {
            id: "node-terminal-safe",
            type: "terminal",
            title: "Preview owner",
            terminalTabId: "tab-preview-safe",
            x: 0,
            y: 0,
            width: 820,
            height: 460,
          },
          {
            id: "node-preview-safe",
            type: "preview",
            title: "Preview localhost",
            terminalTabId: "tab-preview-safe",
            previewPaneId: "pane-preview",
            linkedTerminalPaneId: "pane-terminal",
            previewUrl: "http://127.0.0.1:43210",
            x: 860,
            y: 0,
            width: 620,
            height: 420,
          },
        ],
        selectedNodeId: "node-preview-safe",
        selectedNodeIds: ["node-preview-safe"],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });

    await closeActivePane();
    const state = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            tabs: Array<{
              id: string;
              activePaneId: string;
              terminals: Array<{
                id: string;
                paneId: string;
                previewUrl?: string;
              }>;
              splitLayout: unknown;
            }>;
            canvasState: { nodes: Array<{ id: string; type: string }> };
          };
        };
      }
    ).__termfleetWorkspaceStore?.getState();
    return {
      tab: state?.tabs.find((tab) => tab.id === "tab-preview-safe"),
      nodes: state?.canvasState.nodes,
    };
  });

  expect(result.tab).toMatchObject({
    id: "tab-preview-safe",
    activePaneId: "pane-terminal",
    terminals: [
      {
        id: "pty-preview-owner",
        paneId: "pane-terminal",
        previewUrl: "http://127.0.0.1:43210",
      },
    ],
  });
  expect(result.nodes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: "node-terminal-safe", type: "terminal" }),
    ]),
  );
  expect(result.nodes).not.toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: "node-preview-safe" }),
    ]),
  );
});

test("map shell header prefers summarized task path and now over raw prompt chrome", async ({
  page,
}) => {
  const lanePlan = `
| ID         | Title                            | Priority | Status            | Dependencies |
| ---------- | -------------------------------- | -------- | ----------------- | ------------ |
| TC-027     | LLM task extraction lane          | P1       | IN_PROGRESS       | -            |

### TC-027: LLM task extraction lane

Acceptance:

- DONE: Parse stable lane checklist items.
- DONE: Render completed lane tasks.
- TODO: Render remaining lane tasks.
`;
  await page.addInitScript((masterPlan) => {
    let callbackId = 1;
    const callbacks = new Map<number, unknown>();
    (
      window as typeof window & {
        __TAURI_INTERNALS__?: Record<string, unknown>;
      }
    ).__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main" },
      },
      callbacks,
      transformCallback(callback: unknown) {
        const id = callbackId++;
        callbacks.set(id, callback);
        return id;
      },
      unregisterCallback(id: number) {
        callbacks.delete(id);
      },
      async invoke(command: string) {
        if (command === "fs_read_file") return masterPlan;
        if (command === "daemon_status")
          return { reachable: false, mode: "browser" };
        if (command === "daemon_ensure_running")
          return { reachable: false, mode: "browser", message: "browser" };
        if (command === "grid_snapshot") {
          return JSON.stringify({
            cols: 80,
            rows: 24,
            cursor_x: 0,
            cursor_y: 0,
            cells: [],
          });
        }
        return null;
      },
    };
  }, lanePlan);

  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            workspaceUiState: Record<string, unknown>;
            tabs: Array<{
              id: string;
              title: string;
              activePaneId?: string;
              terminals: unknown[];
            }>;
            canvasState: {
              nodes: Array<{
                id: string;
                type: string;
                terminalTabId?: string;
              }>;
            };
            updateTab: (id: string, updates: Record<string, unknown>) => void;
            updateCanvasNode: (
              id: string,
              updates: Record<string, unknown>,
            ) => void;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    store.setState({
      workspaceUiState: {
        ...state.workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
    });
    const node = state.canvasState.nodes.find(
      (candidate) => candidate.type === "terminal",
    );
    if (!node?.terminalTabId)
      throw new Error("Terminal map node is unavailable");
    const tab = state.tabs.find(
      (candidate) => candidate.id === node.terminalTabId,
    );
    if (!tab) throw new Error("Terminal tab is unavailable");
    store.getState().updateCanvasNode(node.id, {
      taskBinding: {
        taskId: "TC-027",
        planPath:
          "/media/endlessblink/data/my-projects/ai-development/devops/termfleet/MASTER_PLAN.md",
      },
    });
    store.getState().updateTab(tab.id, {
      title: "endlessblink",
      initialCwd:
        "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
      terminals: [
        {
          id: "pty-summary-fixture",
          paneId: node.id,
          cols: 100,
          rows: 30,
          status: "running",
          currentActivity: "Running 2 tests using 1 worker",
          terminalOutput: [
            'npx playwright test tests/map-terminal-rendering.spec.ts -g "map shell header prefers summarized task path and now" --reporter=line',
            "Running 2 tests using 1 worker",
            "… +35 lines (ctrl + t to view transcript)",
            "1 passed (10.5s)",
            "The next assertion was still expecting the sidebar to disappear when the terminal summary becomes stale. That is exactly the old changing behavior.",
            "Working (10m 52s • esc to interrupt)",
          ].join("\n"),
          statusSummary: {
            task: "Running 2 tests using 1 worker",
            path: "inner-dialogue",
            now: "stale. That is exactly the old changing behavior.",
            status: "working",
            provider: "shell",
            confidence: "medium",
          },
        },
      ],
    });
  });

  // Contract: with a bound plan task and no readable activity, the task IS the one
  // prominent line (promoted into the title slot); raw prompt chrome never shows.
  await expect(page.getByTestId("canvas-terminal-node-description")).toHaveText(
    "LLM task extraction lane",
  );
  await expect(page.getByTestId("canvas-terminal-node-workspace")).toHaveText(
    "termfleet",
  );
  // Cards render the terminal's full path (see cockpit screenshots) — the junk
  // summary path ("inner-dialogue") must not replace it.
  await expect(page.getByTestId("canvas-terminal-node-header-path")).toHaveText(
    "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
  );
  // The raw transcript line never reaches the card.
  await expect(
    page.getByTestId("canvas-terminal-node-header"),
  ).not.toContainText("Running 2 tests");
  await expect(page.getByTestId("canvas-terminal-node-now")).not.toContainText(
    "stale",
  );
  await expect(page.getByTestId("canvas-terminal-task-sidebar")).toBeVisible();
  await expect(page.getByTestId("canvas-terminal-task-sidebar")).toContainText(
    "Tasks",
  );
  await expect(page.getByTestId("canvas-terminal-task-sidebar")).toContainText(
    "3",
  );
  await expect(page.getByTestId("canvas-terminal-task-progress")).toHaveAttribute(
    "aria-label",
    "2 of 3 tasks complete",
  );
  await expect(page.getByTestId("canvas-terminal-task-row")).toHaveCount(3);
  const contentBox = await page
    .getByTestId("canvas-terminal-task-content")
    .boundingBox();
  const tasksBox = await page
    .getByTestId("canvas-terminal-task-sidebar")
    .boundingBox();
  if (!contentBox || !tasksBox)
    throw new Error("Terminal content column or task sidebar is not visible");
  expect(tasksBox.x).toBeGreaterThanOrEqual(
    contentBox.x + contentBox.width - 1,
  );
  expect(tasksBox.width).toBeGreaterThanOrEqual(220);
  expect(contentBox.width).toBeGreaterThan(560);
  expect(Math.abs(tasksBox.y - contentBox.y)).toBeLessThanOrEqual(1);
  const viewportBeforeTaskScroll = await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            canvasState: { viewport: { x: number; y: number; zoom: number } };
          };
        };
      }
    ).__termfleetWorkspaceStore;
    return store?.getState().canvasState.viewport;
  });
  await page.mouse.move(
    tasksBox.x + tasksBox.width / 2,
    tasksBox.y + Math.min(tasksBox.height - 8, 80),
  );
  await page.mouse.wheel(0, -420);
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: {
                  viewport: { x: number; y: number; zoom: number };
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        return store?.getState().canvasState.viewport;
      }),
    )
    .toEqual(viewportBeforeTaskScroll);
  await expect(
    page.getByRole("main").getByRole("button", { name: "Close endlessblink" }),
  ).toBeVisible();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            tabs: Array<{
              id: string;
              title: string;
              activePaneId?: string;
              terminals: Array<{ paneId?: string }>;
            }>;
            canvasState: {
              nodes: Array<{
                id: string;
                type: string;
                terminalTabId?: string;
              }>;
            };
            updateTab: (id: string, updates: Record<string, unknown>) => void;
            updateCanvasNode: (
              id: string,
              updates: Record<string, unknown>,
            ) => void;
          };
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    const node = state.canvasState.nodes.find(
      (candidate) => candidate.type === "terminal",
    );
    if (!node?.terminalTabId)
      throw new Error("Terminal map node is unavailable");
    const tab = state.tabs.find(
      (candidate) => candidate.id === node.terminalTabId,
    );
    if (!tab) throw new Error("Terminal tab is unavailable");
    store.getState().updateCanvasNode(node.id, { taskBinding: undefined });
    store.getState().updateTab(tab.id, {
      title: "Terminal",
      terminals: [
        {
          id: "pty-stale-summary-fixture",
          paneId: node.id,
          cols: 100,
          rows: 30,
          status: "running",
          currentActivity: "« | gpt-5.5 default · -",
          terminalOutput: [
            "translate to hebrew",
            "What changed:",
            "- server-side quality gate now validates generated posts",
            "- editor button regression passed",
            "› Use /skills to list available skills",
            "gpt-5.5 default · ~",
          ].join("\n"),
          statusSummary: {
            task: "Terminal",
            path: "workspace root unknown",
            now: "« | gpt-5.5 default · -",
            status: "working",
            provider: "shell",
            confidence: "low",
          },
        },
      ],
    });
  });

  // Contract update: a raw scrollback scrape is not a captured task; the card shows
  // the honest attention state and never leaks model-chrome junk.
  await expect(page.getByTestId("canvas-terminal-node-header-title")).toHaveText(
    "Needs attention",
  );
  // TC-060 R1: no declared task is no longer a blank — the card falls back to a
  // true state line, and must never show the old placeholder.
  await expect(
    page.getByTestId("canvas-terminal-node-description"),
  ).not.toHaveText("Task not captured");
  await expect(
    page.getByTestId("canvas-terminal-node-description"),
  ).not.toBeEmpty();
  await expect(page.getByTestId("canvas-terminal-node-now")).not.toContainText(
    "gpt-5.5 default",
  );

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            tabs: Array<{
              id: string;
              title: string;
              terminals: Array<{ paneId?: string }>;
            }>;
            canvasState: {
              nodes: Array<{
                id: string;
                type: string;
                terminalTabId?: string;
              }>;
            };
            updateTab: (id: string, updates: Record<string, unknown>) => void;
          };
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    const node = state.canvasState.nodes.find(
      (candidate) => candidate.type === "terminal",
    );
    if (!node?.terminalTabId)
      throw new Error("Terminal map node is unavailable");
    const tab = state.tabs.find(
      (candidate) => candidate.id === node.terminalTabId,
    );
    if (!tab) throw new Error("Terminal tab is unavailable");
    store.getState().updateTab(tab.id, {
      title: "Terminal",
      terminals: [
        {
          id: "pty-gibberish-summary-fixture",
          paneId: node.id,
          cols: 100,
          rows: 30,
          status: "running",
          currentActivity: "› sfgdsafgd ||> sfgdsafg ||> sfgdsaf",
          terminalOutput: [
            "translate to hebrew",
            "Verified:",
            "- production route: 200 OK",
            "- Live UI smoke test clicked the real production menu action",
            "You can start the process now.",
            "› sfgdsafgd ||> sfgdsafg ||> sfgdsaf",
            "gpt-5.5 default · ~",
          ].join("\n"),
          statusSummary: {
            task: "Supervised agent run",
            path: "home/endlessblink",
            now: "› sfgdsafgd ||> sfgdsafg ||> sfgdsaf",
            status: "working",
            provider: "shell",
            confidence: "low",
          },
        },
      ],
    });
  });

  // Scraped buffer text is not a captured task; the card reports attention without
  // leaking the gibberish prompt or internal placeholder.
  await expect(page.getByTestId("canvas-terminal-node-header-title")).toHaveText(
    "Needs attention",
  );
  // TC-060 R1: no declared task is no longer a blank — the card falls back to a
  // true state line, and must never show the old placeholder.
  await expect(page.getByTestId("canvas-terminal-node-header")).not.toContainText(
    "Task not captured",
  );
  await expect(page.getByTestId("canvas-terminal-node-now")).not.toContainText(
    "sfgdsafgd",
  );
  await expect(
    page.getByTestId("canvas-terminal-node-description"),
  ).not.toContainText("Supervised agent run");

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            tabs: Array<{
              id: string;
              title: string;
              terminals: Array<{ paneId?: string }>;
            }>;
            canvasState: {
              nodes: Array<{
                id: string;
                type: string;
                terminalTabId?: string;
              }>;
            };
            updateTab: (id: string, updates: Record<string, unknown>) => void;
          };
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    const node = state.canvasState.nodes.find(
      (candidate) => candidate.type === "terminal",
    );
    if (!node?.terminalTabId)
      throw new Error("Terminal map node is unavailable");
    const tab = state.tabs.find(
      (candidate) => candidate.id === node.terminalTabId,
    );
    if (!tab) throw new Error("Terminal tab is unavailable");
    store.getState().updateTab(tab.id, {
      title: "Terminal",
      terminals: [
        {
          id: "pty-skills-summary-fixture",
          paneId: node.id,
          cols: 100,
          rows: 30,
          status: "running",
          currentActivity: "«│ gpt-5.5 default • -",
          terminalOutput: [
            "mirror that architecture for post rewrites instead of adding a one-off",
            "The editor already has a screenplay conversion preview pattern; I'll mirror that architecture for post rewrites.",
            "Explored",
            "Search .impeccable.md in .",
            "Read screenplay-convert-dialog.tsx, smoke.spec.ts, editor-ai-regression.spec.ts",
            "Reviewing approval request (1m 48s • esc to interrupt)",
            "apply_patch touching /media/endlessblink/data/my-projects/ai-development/inner-dialogue",
            "Use /skills to list available skills",
            "«│ gpt-5.5 default • -",
          ].join("\n"),
          statusSummary: {
            task: "Terminal",
            path: "home/endlessblink",
            now: "Use /skills to list available skills",
            status: "working",
            provider: "shell",
            confidence: "low",
          },
        },
      ],
    });
  });

  // Contract update: the scraped ask is not a captured task; the card admits it and
  // the junk candidates (/skills chrome, model banner) never leak.
  await expect(page.getByTestId("canvas-terminal-node-header-title")).toHaveText(
    "Needs attention",
  );
  // TC-060 R1: no declared task is no longer a blank — the card falls back to a
  // true state line, and must never show the old placeholder.
  await expect(page.getByTestId("canvas-terminal-node-header")).not.toContainText(
    "Task not captured",
  );
  await expect(page.getByTestId("canvas-terminal-node-now")).not.toContainText(
    "/skills",
  );
  await expect(page.getByTestId("canvas-terminal-node-now")).not.toContainText(
    "gpt-5.5 default",
  );

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            tabs: Array<{
              id: string;
              title: string;
              terminals: Array<{ paneId?: string }>;
            }>;
            canvasState: {
              nodes: Array<{
                id: string;
                type: string;
                terminalTabId?: string;
              }>;
            };
            updateTab: (id: string, updates: Record<string, unknown>) => void;
          };
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    const node = state.canvasState.nodes.find(
      (candidate) => candidate.type === "terminal",
    );
    if (!node?.terminalTabId)
      throw new Error("Terminal map node is unavailable");
    const tab = state.tabs.find(
      (candidate) => candidate.id === node.terminalTabId,
    );
    if (!tab) throw new Error("Terminal tab is unavailable");
    store.getState().updateTab(tab.id, {
      title: "Terminal",
      terminals: [
        {
          id: "pty-playwright-summary-fixture",
          paneId: node.id,
          cols: 100,
          rows: 30,
          status: "running",
          currentActivity: "Running 2 tests using 1 worker",
          terminalOutput: [
            'npx playwright test tests/map-terminal-rendering.spec.ts -g "map shell header prefers summarized task path and now" --reporter=line',
            "Running 2 tests using 1 worker",
            "… +35 lines (ctrl + t to view transcript)",
            "1 passed (10.5s)",
          ].join("\n"),
          statusSummary: {
            task: "Running 2 tests using 1 worker",
            path: "devops/termfleet",
            now: "stale. That is exactly the old changing behavior.",
            status: "working",
            provider: "shell",
            confidence: "medium",
          },
        },
      ],
    });
  });

  // Contract update: with no bound/declared task the card admits "Task not captured";
  // the stale scrape line never shows anywhere.
  // TC-060 R1: no declared task is no longer a blank — the card falls back to a
  // true state line, and must never show the old placeholder.
  await expect(
    page.getByTestId("canvas-terminal-node-description"),
  ).not.toHaveText("Task not captured");
  await expect(
    page.getByTestId("canvas-terminal-node-description"),
  ).not.toBeEmpty();
  await expect(page.getByTestId("canvas-terminal-node-now")).not.toContainText(
    "stale",
  );

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            tabs: Array<{
              id: string;
              title: string;
              terminals: Array<{ paneId?: string }>;
            }>;
            canvasState: {
              nodes: Array<{
                id: string;
                type: string;
                terminalTabId?: string;
              }>;
            };
            updateTab: (id: string, updates: Record<string, unknown>) => void;
          };
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    const node = state.canvasState.nodes.find(
      (candidate) => candidate.type === "terminal",
    );
    if (!node?.terminalTabId)
      throw new Error("Terminal map node is unavailable");
    const tab = state.tabs.find(
      (candidate) => candidate.id === node.terminalTabId,
    );
    if (!tab) throw new Error("Terminal tab is unavailable");
    store.getState().updateTab(tab.id, {
      title: "Terminal",
      terminals: [
        {
          id: "pty-tool-log-summary-fixture",
          paneId: node.id,
          cols: 100,
          rows: 30,
          status: "running",
          currentActivity: "Search",
          terminalOutput: [
            "I’m going to wire the real sidebar into the terminal body now. The key change is: the terminal output area becomes a two-column layout only when task rows exist; otherwise it stays unchanged.",
            "Explored",
            "Read MagicCanvas.tsx",
            "Search",
            'terminalTaskPanel|canvas-terminal-task-sidebar|agentTaskPanel|TerminalComponent|nodeBody|terminalBody|liveTerminalBody|node.type === "terminal" ? in MagicCanvas.tsx',
            "Read MagicCanvas.tsx",
          ].join("\n"),
          statusSummary: {
            task: "Search",
            path: "devops/termfleet",
            now: "terminalBody|liveTerminalBody|node.type ...",
            status: "working",
            provider: "shell",
            confidence: "low",
          },
        },
      ],
    });
  });

  // Junk "Search" tool-log never stands as a title — the row is hidden entirely.
  await expect(page.getByTestId("canvas-terminal-node-header-title")).toHaveText(
    "Needs attention",
  );
  await expect(page.getByTestId("canvas-terminal-node-now")).not.toContainText(
    "terminalBody|liveTerminalBody",
  );
  await expect(page.getByTestId("canvas-terminal-task-sidebar")).toHaveCount(0);
  await expect(page.getByTestId("canvas-terminal-task-rail")).toContainText(
    "Tasks",
  );
  await expect(page.getByTestId("canvas-terminal-task-rail")).toContainText(
    "No list",
  );
  await expect(page.getByTestId("canvas-terminal-task-row")).toHaveCount(0);
  await expect(page.getByTestId("canvas-terminal-task-empty")).toHaveCount(0);

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            tabs: Array<{
              id: string;
              title: string;
              terminals: Array<{ paneId?: string }>;
            }>;
            canvasState: {
              nodes: Array<{
                id: string;
                type: string;
                terminalTabId?: string;
              }>;
            };
            updateTab: (id: string, updates: Record<string, unknown>) => void;
          };
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    const node = state.canvasState.nodes.find(
      (candidate) => candidate.type === "terminal",
    );
    if (!node?.terminalTabId)
      throw new Error("Terminal map node is unavailable");
    const tab = state.tabs.find(
      (candidate) => candidate.id === node.terminalTabId,
    );
    if (!tab) throw new Error("Terminal tab is unavailable");
    store.getState().updateTab(tab.id, {
      terminals: [
        {
          id: "pty-plan-mode-menu-fixture",
          paneId: node.id,
          cols: 100,
          rows: 30,
          status: "running",
          currentActivity: "Working",
          statusSummary: {
            task: "Running verify:canvas-all",
            path: "devops/termfleet",
            now: "Press enter to confirm or esc to go back",
            status: "working",
            provider: "shell",
            confidence: "medium",
            tasks: [
              {
                id: "stale-term",
                text: "TERM",
                provenance: "summary",
                at: Date.now(),
                excerpt: "stale bad task",
                sourceHash: "stale-term",
              },
            ],
          },
          taskLineup: [
            {
              id: "stale-term",
              content: "TERM",
              status: "pending",
              source: "summary",
              updatedAt: Date.now(),
            },
          ],
          terminalOutput: [
            "Implement this plan?",
            "› Implement the plan.",
            "1. Yes, implement this plan",
            "2. Yes, clear context and implement",
            "3. No, stay in Plan mode",
            "Press enter to confirm or esc to go back",
          ].join("\n"),
        },
      ],
    });
  });

  await expect(page.getByTestId("canvas-terminal-task-row")).toHaveCount(0);

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            tabs: Array<{
              id: string;
              title: string;
              terminals: Array<{ paneId?: string }>;
            }>;
            canvasState: {
              nodes: Array<{
                id: string;
                type: string;
                terminalTabId?: string;
              }>;
            };
            updateTab: (id: string, updates: Record<string, unknown>) => void;
          };
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    const node = state.canvasState.nodes.find(
      (candidate) => candidate.type === "terminal",
    );
    if (!node?.terminalTabId)
      throw new Error("Terminal map node is unavailable");
    const tab = state.tabs.find(
      (candidate) => candidate.id === node.terminalTabId,
    );
    if (!tab) throw new Error("Terminal tab is unavailable");
    const paneId = tab.activePaneId ?? node.id;
    store.getState().updateTab(tab.id, {
      terminals: [
        {
          id: "pty-real-prompt-fixture",
          paneId,
          cols: 100,
          rows: 30,
          status: "running",
          currentActivity: "Working",
          terminalOutput: [
            "Working (48s • esc to interrupt)",
            "› Find and fix a bug in @filename",
            "gpt-5.5 default",
          ].join("\n"),
        },
      ],
    });
  });

  await expect(page.getByTestId("canvas-terminal-task-row")).toHaveCount(0);

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            tabs: Array<{
              id: string;
              title: string;
              activePaneId?: string;
              terminals: Array<{ paneId?: string }>;
            }>;
            canvasState: {
              nodes: Array<{
                id: string;
                type: string;
                terminalTabId?: string;
              }>;
            };
            updateTab: (id: string, updates: Record<string, unknown>) => void;
          };
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    const node = state.canvasState.nodes.find(
      (candidate) => candidate.type === "terminal",
    );
    if (!node?.terminalTabId)
      throw new Error("Terminal map node is unavailable");
    const tab = state.tabs.find(
      (candidate) => candidate.id === node.terminalTabId,
    );
    if (!tab) throw new Error("Terminal tab is unavailable");
    const paneId = tab.activePaneId ?? node.id;
    store.getState().updateTab(tab.id, {
      terminals: [
        {
          id: "pty-lineup-state-fixture",
          paneId,
          cols: 100,
          rows: 30,
          status: "running",
          currentActivity: "Working",
          terminalOutput: [
            "Random terminal text that must not become tasks.",
            "› Delete text in the TUI",
            "Working on the task sidebar.",
          ].join("\n"),
          taskLineup: [
            {
              id: "todo-sidebar-canonical",
              content: "Make the sidebar source canonical",
              status: "in_progress",
              source: "todo-write",
              updatedAt: 1000,
            },
            {
              id: "todo-sidebar-scope",
              content: "Show only the agent/current lane's lineup",
              status: "pending",
              source: "todo-write",
              updatedAt: 1000,
            },
            {
              id: "todo-sidebar-done",
              content: "Render completed tasks crossed and muted",
              status: "completed",
              source: "todo-write",
              updatedAt: 1000,
            },
          ],
        },
      ],
    });
  });

  await expect(page.getByTestId("canvas-terminal-task-sidebar")).toBeVisible();
  await expect(page.getByTestId("canvas-terminal-task-sidebar")).toContainText(
    "Tasks",
  );
  await expect(page.getByTestId("canvas-terminal-task-sidebar")).toContainText(
    "3",
  );
  await expect(page.getByTestId("canvas-terminal-task-row")).toHaveCount(3);

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            tabs: Array<{
              id: string;
              title: string;
              terminals: Array<Record<string, unknown>>;
            }>;
            canvasState: {
              nodes: Array<{
                id: string;
                type: string;
                terminalTabId?: string;
              }>;
            };
            updateTab: (id: string, updates: Record<string, unknown>) => void;
          };
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    const node = state.canvasState.nodes.find(
      (candidate) => candidate.type === "terminal",
    );
    if (!node?.terminalTabId)
      throw new Error("Terminal map node is unavailable");
    const tab = state.tabs.find(
      (candidate) => candidate.id === node.terminalTabId,
    );
    if (!tab) throw new Error("Terminal tab is unavailable");
    const terminal = tab.terminals[0];
    store.getState().updateTab(tab.id, {
      terminals: [
        {
          ...terminal,
          terminalOutput: [
            "Implement this plan?",
            "1. Yes, implement this plan",
            "2. No, stay in Plan mode",
            "TERM",
          ].join("\n"),
        },
      ],
    });
  });

  await expect(page.getByTestId("canvas-terminal-task-sidebar")).toBeVisible();
  await expect(page.getByTestId("canvas-terminal-task-row")).toHaveCount(3);
  await expect(
    page.getByTestId("canvas-terminal-task-row").nth(0),
  ).toContainText("Make the sidebar source canonical");
  await expect(
    page.getByTestId("canvas-terminal-task-row").nth(1),
  ).toContainText("Show only the agent/current lane");
  await expect(
    page.getByTestId("canvas-terminal-task-row").nth(2),
  ).toContainText("Render completed tasks crossed and muted");
});

// TF-047: the running command's description reaches the summary but the header
// still rejects it during the in-flight Task/Goal/Now redesign.
test("map shell header uses durable activity instead of stale transcript summary", async ({
  page,
}) => {
  await page.goto(process.env.TERMFLEET_TEST_BASE_URL ?? "http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await expect(page.getByText("Restoring workspace", {exact:true})).toHaveCount(0);
  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            workspaceUiState: Record<string, unknown>;
            tabs: Array<{ id: string; title: string; terminals: unknown[] }>;
            canvasState: {
              nodes: Array<{
                id: string;
                type: string;
                terminalTabId?: string;
              }>;
            };
            updateTab: (id: string, updates: Record<string, unknown>) => void;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    store.setState({
      workspaceUiState: {
        ...state.workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
    });
    const node = state.canvasState.nodes.find(
      (candidate) => candidate.type === "terminal",
    );
    if (!node?.terminalTabId)
      throw new Error("Terminal map node is unavailable");
    const tab = state.tabs.find(
      (candidate) => candidate.id === node.terminalTabId,
    );
    if (!tab) throw new Error("Terminal tab is unavailable");
    // Keep the already attached pane identity; inventing a different PTY here
    // correctly causes transport reconciliation to reset the synthetic activity.
    const attachedPane = tab.terminals[0] as {id:string;paneId:string}|undefined;
    const paneId = attachedPane?.paneId ?? (tab as any).activePaneId ?? node.id;
    const fixturePtyId = attachedPane?.id ?? `terminal-${tab.id}-${paneId}`;
    store.getState().updateCanvasNode(node.id, {
      terminalPtyId: fixturePtyId,
      linkedTerminalPaneId:paneId,
    });
    store.getState().updateTab(tab.id, {
      activePaneId:paneId,
      splitLayout:{id:paneId,type:"terminal"},
      title: "Terminal",
      initialCwd:
        "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
      terminals: [
        {
          id: fixturePtyId,
          paneId,
          cols: 100,
          rows: 30,
          status: "running",
          currentActivity: "web$ npm run unfinished prompt text",
          durableActivity: {
            title: "Testing checkout flow",
            subtitle: "12 tests · Chromium",
            status: "running",
            command: "npx playwright test tests/checkout.spec.ts",
            source: "command",
            startedAt: Date.now() - 1000,
            updatedAt: Date.now(),
          },
          terminalOutput: [
            "npx playwright test tests/checkout.spec.ts --project=chromium",
            "Running 12 tests using 1 worker",
            "web$ npm run unfinished prompt text",
          ].join("\n"),
          statusSummary: {
            task: "Search",
            path: "devops/termfleet",
            now: "web$ npm run unfinished prompt text",
            status: "working",
            provider: "shell",
            confidence: "high",
          },
        },
      ],
    });
  });

  // Contract: the durable activity supplies the plain-language title; the junk
  // scrape summary ("Search", unfinished prompt text) never shows.
  await expect(
    page.getByTestId("canvas-terminal-node-header-title"),
  ).toHaveText("Testing checkout flow");
  await expect(
    page.getByTestId("canvas-terminal-node-header"),
  ).not.toContainText("web$ npm run");
  await expect(
    page.getByTestId("canvas-terminal-node-header-title"),
  ).not.toHaveText("Search");
  await expect(page.getByTestId("canvas-terminal-node-now")).not.toContainText(
    "unfinished prompt",
  );
  await expect(page.getByTestId("canvas-terminal-task-rail")).toContainText(
    "No list",
  );
  await expect(page.getByTestId("canvas-terminal-task-row")).toHaveCount(0);
  await expect(page.getByTestId("canvas-terminal-task-rail")).not.toContainText(
    "Testing checkout flow",
  );
});

test("map shell header replaces source-file activity with readable task activity", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            workspaceUiState: Record<string, unknown>;
            tabs: Array<{
              id: string;
              title: string;
              activePaneId?: string;
              terminals: unknown[];
            }>;
            canvasState: {
              nodes: Array<{
                id: string;
                type: string;
                terminalTabId?: string;
              }>;
            };
            updateTab: (id: string, updates: Record<string, unknown>) => void;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    store.setState({
      workspaceUiState: {
        ...state.workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
    });
    const node = state.canvasState.nodes.find(
      (candidate) => candidate.type === "terminal",
    );
    if (!node?.terminalTabId)
      throw new Error("Terminal map node is unavailable");
    const tab = state.tabs.find(
      (candidate) => candidate.id === node.terminalTabId,
    );
    if (!tab) throw new Error("Terminal tab is unavailable");
    const paneId = node.id;
    store.getState().updateCanvasNode(node.id, {
      terminalPtyId: "pty-map-source-file-activity",
    });
    store.getState().updateTab(tab.id, {
      title: "bina-ve-ze",
      initialCwd:
        "/media/endlessblink/data/my-projects/ai-development/web-dev/bina-ve-ze",
      terminals: [
        {
          id: "pty-map-source-file-activity",
          paneId,
          cols: 100,
          rows: 30,
          status: "running",
          currentActivity: "Editing ModelScene.tsx",
          statusSummary: {
            task: "#36 Bottom-sheet pull-up + clearer launcher button",
            path: "web-dev/bina-ve-ze",
            now: "Editing ModelScene.tsx",
            status: "working",
            provider: "codex",
            confidence: "high",
            tasksFromTodoWrite: true,
          },
          taskLineup: [
            {
              id: "task-36",
              content: "#36 Bottom-sheet pull-up + clearer launcher button",
              status: "in_progress",
              source: "todo-write",
              updatedAt: Date.now(),
            },
          ],
          terminalOutput: "Editing ModelScene.tsx\n[OMC] thinking",
        },
      ],
    });
  });

  // The activity only restates the task ("Improving <task>"), so there is no distinct
  // second line: the task itself becomes the one prominent line and the raw source-file
  // activity ("ModelScene.tsx") never surfaces.
  // Task, Goal and Now rows always stay visible (fixed rhythm); a Now with nothing
  // distinct to say reads as an honest placeholder instead of disappearing.
  await expect(
    page.getByTestId("canvas-terminal-node-header-title"),
  ).toBeVisible();
  await expect(page.getByTestId("canvas-terminal-node-now")).not.toContainText(
    "ModelScene.tsx",
  );
});

test("map shell header treats ready prompt as idle instead of capture failure", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            workspaceUiState: Record<string, unknown>;
            tabs: Array<{
              id: string;
              title: string;
              activePaneId?: string;
              terminals: unknown[];
            }>;
            canvasState: {
              nodes: Array<{
                id: string;
                type: string;
                terminalTabId?: string;
              }>;
            };
            updateTab: (id: string, updates: Record<string, unknown>) => void;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    store.setState({
      workspaceUiState: {
        ...state.workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "map",
      },
    });
    const node = state.canvasState.nodes.find(
      (candidate) => candidate.type === "terminal",
    );
    if (!node?.terminalTabId)
      throw new Error("Terminal map node is unavailable");
    const tab = state.tabs.find(
      (candidate) => candidate.id === node.terminalTabId,
    );
    if (!tab) throw new Error("Terminal tab is unavailable");
    const paneId = node.id;
    store.getState().updateCanvasNode(node.id, {
      terminalPtyId: "pty-map-ready-prompt",
    });
    store.getState().updateTab(tab.id, {
      title: "termfleet",
      initialCwd:
        "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
      terminals: [
        {
          id: "pty-map-ready-prompt",
          paneId,
          cols: 100,
          rows: 30,
          status: "running",
          currentActivity: "TF_HDR_DONE",
          terminalVisibleText: "endlessblink@endlessblink:/repo/termfleet$",
          terminalOutput: "done\nendlessblink@endlessblink:/repo/termfleet$",
          statusSummary: {
            task: "Ready",
            path: "devops/termfleet",
            now: "Awaiting command",
            status: "working",
            provider: "shell",
            confidence: "low",
            tasksFromTodoWrite: false,
          },
        },
      ],
    });
  });

  // TC-060 R1: no declared task is no longer a blank — the card falls back to a
  // true state line, and must never show the old placeholder.
  // Task, Goal and Now rows always stay visible (fixed rhythm); a Now with nothing
  // distinct to say reads as an honest placeholder instead of disappearing.
  await expect(
    page.getByTestId("canvas-terminal-node-header-title"),
  ).toBeVisible();
  // An idle pane with no distinct step collapses to the single honest Task line — the
  // "Now Active" row stays reserved but hidden rather than restating a bare "Idle"
  // status word.
  // Task, Goal and Now rows always stay visible (fixed rhythm); a Now with nothing
  // distinct to say reads as an honest placeholder instead of disappearing.
  await expect(
    page.getByTestId("canvas-terminal-node-header-title"),
  ).toBeVisible();
  // No canned "Working on …" sentence: without pane evidence Now says so honestly.
  await expect(page.getByTestId("canvas-terminal-node-now")).toHaveText(
    "Now not captured",
  );
});

test("split shell header uses the same durable summary policy as the map", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            workspaceUiState: Record<string, unknown>;
            tabs: Array<{
              id: string;
              title: string;
              activePaneId?: string;
              terminals: unknown[];
            }>;
            updateTab: (id: string, updates: Record<string, unknown>) => void;
            setWorkspaceMode: (mode: "split" | "canvas" | "graph") => void;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const state = store.getState();
    // Map is home: setWorkspaceMode("split") now opens the active terminal in
    // full-window focus, which has no header. The split header itself is still
    // shown when focus is off, so set that state directly.
    store.setState({
      workspaceUiState: {
        ...state.workspaceUiState,
        workspaceMode: "split",
        immersiveTerminal: { enabled: false, tabId: null, paneId: null },
      },
    });
    const tab = state.tabs[0];
    if (!tab) throw new Error("Terminal tab is unavailable");
    const paneId = tab.activePaneId ?? "root";
    store.getState().updateTab(tab.id, {
      title: "Terminal",
      initialCwd:
        "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
      terminals: [
        {
          id: "pty-split-durable-policy-fixture",
          paneId,
          cols: 100,
          rows: 30,
          status: "running",
          currentActivity: "Search",
          durableActivity: {
             title: "Improve terminal status summaries",
            subtitle: "terminal status summary contract · 1 test · 1 worker",
            targetPath: "tests/agent-status-summary.spec.ts",
            status: "running",
            command: "npx playwright test tests/agent-status-summary.spec.ts",
            source: "command",
            startedAt: Date.now() - 1000,
            updatedAt: Date.now(),
          },
          terminalOutput: [
            "npx playwright test tests/agent-status-summary.spec.ts",
            "Running 1 test using 1 worker",
            "web$ npm run unfinished prompt text",
          ].join("\n"),
          statusSummary: {
            task: "Search",
            path: "stale/project",
            now: "web$ npm run unfinished prompt text",
            status: "working",
            provider: "shell",
            confidence: "high",
          },
        },
      ],
    });
  });

  // Same durable policy as the map (see "uses durable activity" above): the composed
  // durable line drives the visible summary; junk ("Search", unfinished prompt) never shows.
  // The split header is the shared goal/task/now panel (PaneContextPanel,
  // prefix "split-pane") since 26 Oct 2026; the old split-terminal-summary-*
  // strip and its path line no longer exist.
  const splitPanel = page.locator(".pane-context-panel").filter({
    has: page.locator('[data-testid^="split-pane-"]'),
  }).first();
  await expect(splitPanel).toContainText("Improve terminal status summaries");
  await expect(splitPanel.locator('[data-testid="split-pane-task-row"]')).not.toHaveText(/^\s*Task\s*Search\s*$/);
  await expect(splitPanel).not.toContainText("unfinished prompt");
});

test("map summary cards expose workspace labels for parallel sessions", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            workspaceUiState: Record<string, unknown>;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    const terminalTab = (
      id: string,
      title: string,
      paneId: string,
      initialCwd: string,
      groupId: string | null,
      task: string,
    ) => ({
      id,
      title,
      emoji: "[]",
      color: "#7aa2f7",
      groupId,
      initialCwd,
      terminals: [
        {
          id: `pty-${id}`,
          paneId,
          cols: 80,
          rows: 24,
          status: "running",
          currentActivity: "npm run dev",
          terminalOutput: task,
          statusSummary: {
            task,
            path: initialCwd.split("/").filter(Boolean).slice(-2).join("/"),
            now: "Serving localhost preview",
            status: "working",
            provider: "shell",
            confidence: "medium",
          },
        },
      ],
      splitLayout: { id: paneId, type: "terminal" },
      activePaneId: paneId,
    });

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        canvasSidebarCollapsed: false,
        primarySidebarCollapsed: false,
        primarySidebarPanel: "map",
      },
      groups: [
        {
          id: "group-termfleet",
          name: "TermFleet OSS",
          color: "#7aa2f7",
          projectRoot:
            "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
          lastActiveTabId: "tab-termfleet",
        },
      ],
      terminalGroups: [
        {
          id: "group-termfleet",
          name: "TermFleet OSS",
          color: "#7aa2f7",
          projectRoot:
            "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
          lastActiveTabId: "tab-termfleet",
        },
      ],
      tabs: [
        terminalTab(
          "tab-termfleet",
          "Terminal",
          "pane-termfleet",
          "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
          "group-termfleet",
          "Run TermFleet checks",
        ),
        terminalTab(
          "tab-arthouse",
          "Terminal",
          "pane-arthouse",
          "/media/endlessblink/data/my-projects/ai-development/content-creation/arthouse",
          null,
          "Run Arthouse checks",
        ),
      ],
      activeTabId: "tab-termfleet",
      canvasState: {
        selectedNodeId: "node-termfleet",
        viewport: { x: 0, y: 0, zoom: 1 },
        nodes: [
          {
            id: "node-termfleet",
            type: "terminal",
            title: "Terminal",
            terminalTabId: "tab-termfleet",
            x: 0,
            y: 0,
            width: 620,
            height: 420,
          },
          {
            id: "node-arthouse",
            type: "terminal",
            title: "Terminal",
            terminalTabId: "tab-arthouse",
            terminalCwd:
              "/media/endlessblink/data/my-projects/ai-development/content-creation/arthouse",
            x: 660,
            y: 0,
            width: 620,
            height: 420,
          },
        ],
      },
    });
  });

  const workspaceLabels = page.getByTestId("canvas-terminal-node-workspace");
  await expect(
    workspaceLabels.filter({ hasText: "TermFleet OSS" }),
  ).toBeVisible();
  await expect(workspaceLabels.filter({ hasText: "arthouse" })).toBeVisible();
});

test("map panel summarizes visible nodes by workspace branch role and service", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            workspaceUiState: Record<string, unknown>;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const now = Date.now();
    const group = {
      id: "group-termfleet",
      name: "TermFleet OSS",
      color: "#7aa2f7",
      projectRoot:
        "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
      lastActiveTabId: "tab-shell",
    };
    const tab = (
      id: string,
      title: string,
      paneId: string,
      initialCwd: string,
      groupId: string | null,
      terminal: Record<string, unknown>,
      workstream?: Record<string, unknown>,
    ) => ({
      id,
      title,
      emoji: "[]",
      color: "#7aa2f7",
      groupId,
      initialCwd,
      terminals: [{ id: `pty-${id}`, paneId, cols: 80, rows: 24, ...terminal }],
      splitLayout: { id: paneId, type: "terminal" },
      activePaneId: paneId,
      ...(workstream ? { workstream } : {}),
    });

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        canvasSidebarCollapsed: false,
        primarySidebarCollapsed: false,
        primarySidebarPanel: "map",
      },
      groups: [group],
      terminalGroups: [group],
      activeGroupFilter: null,
      tabs: [
        tab(
          "tab-shell",
          "Terminal",
          "pane-shell",
          "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
          "group-termfleet",
          {
            status: "running",
            statusSummary: { status: "idle", updatedAt: now },
            currentActivity: "npm run dev",
            previewUrl: "http://127.0.0.1:5177",
          },
          {
            kind: "terminal",
            status: "running",
            phase: "active",
            gitBranch: "feat/map-intel",
            createdAt: now,
          },
        ),
        tab(
          "tab-agent",
          "Agent",
          "pane-agent",
          "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
          "group-termfleet",
          {
            status: "running",
            statusSummary: { status: "working", updatedAt: now },
            currentActivity: "coding",
          },
          {
            kind: "agent",
            provider: "codex",
            role: "verifier",
            status: "running",
            phase: "active",
            gitBranch: "feat/map-intel",
            mission: "Verify map intelligence",
            createdAt: now,
          },
        ),
        tab(
          "tab-docs",
          "Terminal",
          "pane-docs",
          "/media/endlessblink/data/my-projects/ai-development/docs-site",
          null,
          {
            status: "running",
            statusSummary: { status: "working", updatedAt: now },
            currentActivity: "pnpm docs",
          },
          {
            kind: "terminal",
            status: "running",
            phase: "active",
            gitBranch: "docs/homepage",
            createdAt: now,
          },
        ),
      ],
      activeTabId: "tab-shell",
      canvasState: {
        selectedNodeId: "node-shell",
        viewport: { x: 0, y: 0, zoom: 1 },
        nodes: [
          {
            id: "node-shell",
            type: "terminal",
            title: "Terminal",
            terminalTabId: "tab-shell",
            x: 0,
            y: 0,
            width: 620,
            height: 420,
          },
          {
            id: "node-agent",
            type: "terminal",
            title: "Agent",
            terminalTabId: "tab-agent",
            x: 660,
            y: 0,
            width: 620,
            height: 420,
          },
          {
            id: "node-docs",
            type: "terminal",
            title: "Terminal",
            terminalTabId: "tab-docs",
            terminalCwd:
              "/media/endlessblink/data/my-projects/ai-development/docs-site",
            x: 0,
            y: 460,
            width: 620,
            height: 420,
          },
          {
            id: "node-preview",
            type: "preview",
            title: "Preview docs",
            terminalTabId: "tab-shell",
            previewPaneId: "pane-preview",
            previewUrl: "http://127.0.0.1:5177",
            x: 660,
            y: 460,
            width: 620,
            height: 420,
          },
        ],
      },
    });
  });
  const mapPanel = page.locator('[aria-label="Operations panel"]');
  // Scope lives in the view options behind the list header's sliders icon (quiet look).
  await mapPanel.getByTestId("map-view-options-toggle").click();
  await mapPanel.getByTestId("map-workspace-summary-toggle").click();
  await expect(mapPanel.getByTestId("map-workspace-summary")).toContainText(
    "2 workspaces",
  );
  await expect(mapPanel.getByTestId("map-workspace-summary")).toContainText(
    "3 roles",
  );
  await expect(mapPanel.getByTestId("map-workspace-summary")).toContainText(
    "2 branches",
  );
  await expect(mapPanel.getByTestId("map-workspace-summary")).toContainText(
    "1 service",
  );
  await expect(
    mapPanel
      .getByTestId("map-workspace-group")
      .filter({ hasText: "TermFleet OSS" }),
  ).toContainText("3 nodes");
  await expect(
    mapPanel
      .getByTestId("map-workspace-group")
      .filter({ hasText: "docs-site" }),
  ).toContainText("1 node");
  await expect(
    mapPanel.getByTestId("map-workspace-summary-facets"),
  ).toContainText("feat/map-intel");
  await expect(
    mapPanel.getByTestId("map-workspace-summary-facets"),
  ).toContainText("docs/homepage");
  await expect(
    mapPanel.getByTestId("map-workspace-summary-facets"),
  ).toContainText("verifier");
  await expect(
    mapPanel.getByTestId("map-workspace-summary-facets"),
  ).toContainText("preview");

  await mapPanel.getByTestId("map-filter-idle").click();
  await expect(
    mapPanel.getByTestId("map-workspace-summary-toggle"),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(mapPanel.getByTestId("map-workspace-summary")).toContainText(
    "1 workspace",
  );
  await expect(
    mapPanel
      .getByTestId("map-workspace-group")
      .filter({ hasText: "TermFleet OSS" }),
  ).toContainText("1 node");
  await expect(
    mapPanel.getByTestId("map-workspace-summary-facets"),
  ).toContainText("preview");
  await expect(
    mapPanel.getByTestId("map-workspace-summary-facets"),
  ).not.toContainText("docs/homepage");
});

test("terminal folders reconcile into project rows without moving the map viewport", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            workspaceUiState: Record<string, unknown>;
            reconcileProjectGroups: () => void;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    const terminalTab = (
      id: string,
      title: string,
      paneId: string,
      initialCwd?: string,
    ) => ({
      id,
      title,
      emoji: "[]",
      color: "#7aa2f7",
      groupId: null,
      initialCwd,
      terminals: [
        { id: `pty-${id}`, paneId, cols: 80, rows: 24, status: "running" },
      ],
      splitLayout: { id: paneId, type: "terminal" },
      activePaneId: paneId,
    });

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        primarySidebarPanel: "sessions",
        primarySidebarCollapsed: false,
        canvasSidebarCollapsed: false,
      },
      groups: [
        {
          id: "group-termfleet",
          name: "TermFleet OSS",
          color: "#7aa2f7",
          projectRoot:
            "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
        },
      ],
      terminalGroups: [
        {
          id: "group-termfleet",
          name: "TermFleet OSS",
          color: "#7aa2f7",
          projectRoot:
            "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
        },
      ],
      tabs: [
        terminalTab(
          "tab-termfleet",
          "TermFleet shell",
          "pane-termfleet",
          "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
        ),
        terminalTab(
          "tab-docs",
          "Docs shell",
          "pane-docs",
          "/media/endlessblink/data/my-projects/ai-development/docs-site",
        ),
        terminalTab("tab-inner", "Inner Dialogue shell", "pane-inner"),
      ],
      activeTabId: "tab-termfleet",
      activeGroupFilter: null,
      activeGroupId: null,
      projectRoot: null,
      canvasState: {
        selectedNodeId: "node-termfleet",
        selectedNodeIds: ["node-termfleet"],
        viewport: { x: -321, y: 88, zoom: 0.62 },
        nodes: [
          {
            id: "node-termfleet",
            type: "terminal",
            title: "TermFleet shell",
            terminalTabId: "tab-termfleet",
            x: 0,
            y: 0,
            width: 620,
            height: 420,
          },
          {
            id: "node-docs",
            type: "terminal",
            title: "Docs shell",
            terminalTabId: "tab-docs",
            x: 660,
            y: 0,
            width: 620,
            height: 420,
          },
          {
            id: "node-inner",
            type: "terminal",
            title: "Inner Dialogue shell",
            terminalTabId: "tab-inner",
            terminalCwd:
              "/media/endlessblink/data/my-projects/ai-development/content-creation/inner-dialogue",
            x: 1320,
            y: 0,
            width: 620,
            height: 420,
          },
        ],
      },
    });
    store.getState().reconcileProjectGroups();
  });

  const sidebar = page.getByRole("complementary", {
    name: "Workspace sidebar",
  });
  await sidebar.getByRole("button", { name: "Projects", exact: true }).click();
  await expect(
    sidebar.getByRole("button", { name: "Switch to TermFleet OSS" }),
  ).toBeVisible();
  await expect(
    sidebar.getByRole("button", { name: "Switch to docs-site" }),
  ).toBeVisible();
  await expect(
    sidebar.getByRole("button", { name: "Switch to inner-dialogue" }),
  ).toBeVisible();

  const reconciled = await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            tabs: Array<{ id: string; groupId: string | null }>;
            groups: Array<{ id: string; name: string; projectRoot?: string }>;
            canvasState: { viewport: { x: number; y: number; zoom: number } };
          };
        };
      }
    ).__termfleetWorkspaceStore;
    const state = store?.getState();
    return {
      groups: state?.groups.map((group) => ({
        name: group.name,
        root: group.projectRoot,
        count: state.tabs.filter((tab) => tab.groupId === group.id).length,
      })),
      viewport: state?.canvasState.viewport,
    };
  });
  expect(reconciled.groups).toEqual([
    {
      name: "TermFleet OSS",
      root: "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
      count: 1,
    },
    {
      name: "docs-site",
      root: "/media/endlessblink/data/my-projects/ai-development/docs-site",
      count: 1,
    },
    {
      name: "inner-dialogue",
      root: "/media/endlessblink/data/my-projects/ai-development/content-creation/inner-dialogue",
      count: 1,
    },
  ]);
  expect(reconciled.viewport).toEqual({ x: -321, y: 88, zoom: 0.62 });

  await sidebar.getByRole("button", { name: "Switch to docs-site" }).click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                activeGroupFilter: string | null;
                groups: Array<{ id: string; name: string }>;
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const state = store?.getState();
        return state?.groups.find(
          (group) => group.id === state.activeGroupFilter,
        )?.name;
      }),
    )
    .toBe("docs-site");
  await expect(
    sidebar.getByRole("button", { name: "Open session Docs shell" }),
  ).toBeVisible();
  await expect(
    sidebar.getByRole("button", { name: "Open session TermFleet shell" }),
  ).not.toBeVisible();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: {
                  viewport: { x: number; y: number; zoom: number };
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        return store?.getState().canvasState.viewport;
      }),
    )
    .toEqual({ x: -321, y: 88, zoom: 0.62 });
});

test("idle map filter uses the shared terminal lifecycle", async ({ page }) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });

  const result = await page.evaluate(async () => {
    const { MAP_FILTERS, nodeMatchesMapFilter } =
      await import("/src/lib/mapNodeFilters.ts");
    const terminalNode = {
      id: "node-terminal",
      type: "terminal",
      title: "Terminal",
      terminalTabId: "tab-terminal",
      x: 0,
      y: 0,
      width: 820,
      height: 460,
    };
    const previewNode = {
      ...terminalNode,
      id: "node-preview",
      type: "preview",
      previewUrl: "http://localhost:5177",
    };
    const tab = (status: string, completedByCommand = false) => ({
      id: "tab-terminal",
      title: "Terminal",
      emoji: "[]",
      color: "#7aa2f7",
      groupId: null,
      terminals: [
        {
          id: "pty-terminal",
          paneId: "pane-terminal",
          cols: 80,
          rows: 24,
          statusSummary: { status, completedByCommand },
        },
      ],
      splitLayout: { id: "pane-terminal", type: "terminal" },
      activePaneId: "pane-terminal",
    });

    return {
      filters: MAP_FILTERS,
      idleTerminalMatches: nodeMatchesMapFilter(
        terminalNode as never,
        tab("idle") as never,
        "idle" as never,
      ),
      runningTerminalMatches: nodeMatchesMapFilter(
        terminalNode as never,
        tab("working") as never,
        "idle" as never,
      ),
      previewNodeMatches: nodeMatchesMapFilter(
        previewNode as never,
        tab("idle") as never,
        "idle" as never,
      ),
      doneTerminalMatches: nodeMatchesMapFilter(
        terminalNode as never,
        tab("done") as never,
        "done" as never,
      ),
      completedDoneCommandMatches: nodeMatchesMapFilter(
        terminalNode as never,
        tab("idle", true) as never,
        "done" as never,
      ),
      idleTerminalIsDone: nodeMatchesMapFilter(
        terminalNode as never,
        tab("idle") as never,
        "done" as never,
      ),
    };
  });

  expect(result.filters).toContainEqual({ id: "idle", label: "Idle" });
  expect(result.filters).toContainEqual({ id: "done", label: "Done" });
  expect(result.filters).not.toContainEqual({
    id: "preview",
    label: "Preview",
  });
  expect(result.filters).not.toContainEqual({ id: "testing", label: "Tests" });
  expect(result.idleTerminalMatches).toBe(true);
  expect(result.runningTerminalMatches).toBe(false);
  expect(result.previewNodeMatches).toBe(false);
  expect(result.doneTerminalMatches).toBe(true);
  expect(result.completedDoneCommandMatches).toBe(true);
  expect(result.idleTerminalIsDone).toBe(false);
});

test("map sidebar filters operations nodes by visible work state", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (
            window as typeof window & { __termfleetCopied?: string[] }
          ).__termfleetCopied ??= [];
          (
            window as typeof window & { __termfleetCopied?: string[] }
          ).__termfleetCopied?.push(text);
        },
      },
    });
  });
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            workspaceUiState: Record<string, unknown>;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    const now = Date.now();
    const terminalTab = (
      id: string,
      title: string,
      paneId: string,
      terminal: Record<string, unknown>,
      workstream?: Record<string, unknown>,
    ) => ({
      id,
      title,
      emoji: "[]",
      color: "#7aa2f7",
      groupId: null,
      terminals: [{ id: `pty-${id}`, paneId, cols: 80, rows: 24, ...terminal }],
      splitLayout: { id: paneId, type: "terminal" },
      activePaneId: paneId,
      ...(workstream ? { workstream } : {}),
    });

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        canvasSidebarCollapsed: false,
        primarySidebarCollapsed: false,
        primarySidebarPanel: "map",
      },
      tabs: [
        terminalTab("tab-active", "Active shell", "pane-active", {
          status: "running",
          statusSummary: {
            status: "working",
            now: "npm run dev",
            updatedAt: now,
          },
          currentActivity: "npm run dev",
          activityKind: "running",
        }),
        terminalTab("tab-failed", "Failed build", "pane-failed", {
          status: "failed",
          statusSummary: { status: "idle", updatedAt: now },
          currentActivity: "cargo check failed",
        }),
        terminalTab(
          "tab-waiting",
          "Waiting agent",
          "pane-waiting",
          {
            // Waiting is the pane's own badge (TF-044), not leftover workstream words.
            status: "running",
            statusSummary: { status: "waiting", updatedAt: now },
          },
          {
            kind: "agent",
            provider: "codex",
            status: "waiting",
            phase: "needs-input",
            activityKind: "waiting",
            mission: "Review deploy error",
            createdAt: now,
          },
        ),
        terminalTab("tab-done", "Finished task", "pane-done", {
          status: "exited",
          statusSummary: {
            status: "idle",
            completedByCommand: true,
            now: "Ready for review",
            updatedAt: now,
          },
          currentActivity: "Ready for review",
        }),
        terminalTab("tab-preview", "Preview service", "pane-preview", {
          status: "exited",
          statusSummary: { status: "idle", updatedAt: now },
          previewUrl: "http://localhost:5177",
          terminalOutput: "VITE ready at http://localhost:5177\nGET / 200",
        }),
      ],
      activeTabId: "tab-active",
      canvasState: {
        selectedNodeId: "node-active",
        viewport: { x: 0, y: 0, zoom: 1 },
        nodes: [
          {
            id: "node-active",
            type: "terminal",
            title: "Active shell",
            terminalTabId: "tab-active",
            x: 0,
            y: 0,
            width: 820,
            height: 460,
          },
          {
            id: "node-failed",
            type: "terminal",
            title: "Failed build",
            terminalTabId: "tab-failed",
            x: 860,
            y: 0,
            width: 820,
            height: 460,
          },
          {
            id: "node-waiting",
            type: "terminal",
            title: "Waiting agent",
            terminalTabId: "tab-waiting",
            x: 0,
            y: 500,
            width: 820,
            height: 460,
          },
          {
            id: "node-done",
            type: "terminal",
            title: "Finished task",
            terminalTabId: "tab-done",
            x: 860,
            y: 500,
            width: 820,
            height: 460,
          },
          {
            id: "node-preview-terminal",
            type: "terminal",
            title: "Preview service",
            terminalTabId: "tab-preview",
            x: 1720,
            y: 0,
            width: 820,
            height: 460,
          },
        ],
      },
    });
  });
  const mapPanel = page.locator('[aria-label="Operations panel"]');
  await expect(mapPanel.getByTestId("map-filter-all")).toContainText("5");
  // Arrange choices sit behind the list header's sliders icon (quiet look).
  await mapPanel.getByTestId("map-view-options-toggle").click();
  await mapPanel.getByTestId("map-sort-project").click();
  await expect(mapPanel.getByTestId("map-sort-project")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const clippedMapRows = await mapPanel
    .getByTestId("map-node-list")
    .locator(".workspace-sidebar-row")
    .evaluateAll((rows) =>
      rows
        .filter((row) => row.scrollHeight > row.clientHeight)
        .map((row) => ({
          text: row.textContent,
          clientHeight: row.clientHeight,
          scrollHeight: row.scrollHeight,
        })),
    );
  expect(clippedMapRows).toEqual([]);
  const misplacedMapActions = await mapPanel
    .getByTestId("map-node-list")
    .locator(".workspace-sidebar-row")
    .evaluateAll((rows) =>
      rows.flatMap((row) => {
        const action = row.querySelector(".workspace-sidebar-actions");
        if (!action) return [];
        const rowBounds = row.getBoundingClientRect();
        const actionBounds = action.getBoundingClientRect();
        return actionBounds.left >= rowBounds.left &&
          actionBounds.right <= rowBounds.right &&
          actionBounds.top >= rowBounds.top &&
          actionBounds.bottom <= rowBounds.bottom
          ? []
          : [
              {
                row: row.textContent,
                rowBounds: rowBounds.toJSON(),
                actionBounds: actionBounds.toJSON(),
              },
            ];
      }),
    );
  expect(misplacedMapActions).toEqual([]);
  await expect(mapPanel.getByTestId("map-filter-active")).toContainText("1");
  await expect(mapPanel.getByTestId("map-filter-failed")).toContainText("1");
  await expect(mapPanel.getByTestId("map-filter-waiting")).toContainText("1");
  await expect(mapPanel.getByTestId("map-filter-done")).toContainText("1");
  await expect(mapPanel.getByTestId("map-filter-idle")).toContainText("3");
  await expect(mapPanel.getByTestId("map-local-services")).toContainText(
    "1 detected",
  );
  // Services start folded since the quiet map list (2026-11-07); the count
  // still shows, and the rows open on request and fold again.
  await expect(
    mapPanel.getByTestId("map-local-services-toggle"),
  ).toHaveAttribute("aria-expanded", "false");
  await expect(mapPanel.getByTestId("map-local-service-row")).toHaveCount(0);
  await mapPanel.getByTestId("map-local-services-toggle").click();
  await expect(
    mapPanel.getByTestId("map-local-services-toggle"),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(mapPanel.getByTestId("map-local-service-row")).toContainText(
    "localhost:5177",
  );
  await mapPanel.getByTestId("map-local-services-toggle").click();
  await expect(mapPanel.getByTestId("map-local-service-row")).toHaveCount(0);
  await mapPanel.getByTestId("map-local-services-toggle").click();
  await expect(mapPanel.getByTestId("map-local-service-row")).toContainText(
    "stopped",
  );
  await expect(mapPanel.getByTestId("map-local-service-row")).toContainText(
    "Preview service",
  );
  await expect(mapPanel.getByTestId("map-local-service-row")).not.toContainText("localhost:5177:5177");
  await expect(mapPanel.getByTestId("map-local-service-row")).not.toContainText(
    "VITE ready",
  );
  await expect(
    mapPanel.getByRole("button", { name: "Copy http://localhost:5177" }),
  ).toBeVisible();
  await expect(
    mapPanel.getByRole("button", {
      name: "Copy logs for http://localhost:5177",
    }),
  ).toBeVisible();
  await expect(
    mapPanel.getByRole("button", { name: "Open http://localhost:5177 on map" }),
  ).toBeVisible();

  await mapPanel
    .getByRole("button", { name: "Copy http://localhost:5177" })
    .click();
  await expect
    .poll(async () =>
      page.evaluate(() =>
        (
          window as typeof window & { __termfleetCopied?: string[] }
        ).__termfleetCopied?.at(-1),
      ),
    )
    .toBe("http://localhost:5177");
  if (await mapPanel.getByTestId("map-local-service-action-status").count()) {
    await expect(
      mapPanel.getByTestId("map-local-service-action-status"),
    ).toHaveText("URL copied");
  }

  await mapPanel
    .getByRole("button", { name: "Copy logs for http://localhost:5177" })
    .click();
  await expect
    .poll(async () =>
      page.evaluate(() =>
        (
          window as typeof window & { __termfleetCopied?: string[] }
        ).__termfleetCopied?.at(-1),
      ),
    )
    .toContain("GET / 200");
  if (await mapPanel.getByTestId("map-local-service-action-status").count()) {
    await expect(
      mapPanel.getByTestId("map-local-service-action-status"),
    ).toHaveText("Logs copied");
  }

  await mapPanel
    .getByRole("button", { name: "Open http://localhost:5177 on map" })
    .click();
  await expect(
    mapPanel.getByTestId("map-local-service-action-status"),
  ).toHaveText("Map window opened");
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: {
                  selectedNodeId: string | null;
                  nodes: Array<{
                    id: string;
                    type: string;
                    previewUrl?: string;
                  }>;
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const state = store?.getState().canvasState;
        const node = state?.nodes.find(
          (candidate) =>
            candidate.type === "preview" &&
            candidate.previewUrl === "http://localhost:5177",
        );
        return node ? `${state?.selectedNodeId}:${node.id}` : null;
      }),
    )
    .toBe("service-preview-tab-preview-5177:service-preview-tab-preview-5177");
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const raw = localStorage.getItem("terminal-workspace.v1");
        if (!raw) return null;
        const workspace = JSON.parse(raw) as {
          canvasState?: {
            nodes?: Array<{
              id: string;
              type: string;
              previewUrl?: string;
              linkedTerminalPaneId?: string;
            }>;
          };
        };
        const node = workspace.canvasState?.nodes?.find(
          (candidate) => candidate.id === "service-preview-tab-preview-5177",
        );
        return node
          ? `${node.type}:${node.previewUrl}:${node.linkedTerminalPaneId}`
          : null;
      }),
    )
    .toBe("preview:http://localhost:5177:pane-preview");

  await mapPanel.getByTestId("map-local-service-row").click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: { selectedNodeId: string | null };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        return store?.getState().canvasState.selectedNodeId;
      }),
    )
    .toBe("service-preview-tab-preview-5177");

  await mapPanel.getByTestId("map-filter-failed").click();
  // Rows name the pane, not its raw output line.
  await expect(mapPanel.getByTestId("map-node-list")).toContainText(
    "Failed build",
  );
  await expect(mapPanel.getByTestId("map-node-list")).not.toContainText(
    "npm run dev",
  );

  await mapPanel.getByTestId("map-filter-waiting").click();
  await expect(mapPanel.getByTestId("map-node-list")).toContainText(
    "Review deploy error",
  );
  await expect(mapPanel.getByTestId("map-node-list")).not.toContainText(
    "Failed build",
  );

  await mapPanel.getByTestId("map-filter-done").click();
  await expect(
    mapPanel.getByTestId("map-node-list").locator(".workspace-sidebar-row"),
  ).toHaveCount(1);
  await expect(mapPanel.getByTestId("map-node-list")).toContainText(
    "Finished task",
  );
  await expect(
    mapPanel.getByTestId("sidebar-map-node-attention"),
  ).toContainText("Idle");
  await expect(mapPanel.getByTestId("map-node-list")).not.toContainText(
    "Review deploy error",
  );

  await mapPanel.getByTestId("map-filter-idle").click();
  await expect(
    mapPanel.getByTestId("map-node-list").locator(".workspace-sidebar-row"),
  ).toHaveCount(3);
  await expect(mapPanel.getByTestId("map-node-list")).toContainText(
    "Failed build",
  );
  await expect(mapPanel.getByTestId("map-node-list")).toContainText(
    "Finished task",
  );
  await expect(mapPanel.getByTestId("map-node-list")).toContainText(
    "Preview service",
  );
  await expect(mapPanel.getByTestId("map-node-list")).not.toContainText(
    "Active shell",
  );
  await expect(mapPanel.getByTestId("map-node-list")).not.toContainText(
    "Waiting agent",
  );

  await mapPanel.getByTestId("map-filter-all").click();
  await expect(mapPanel.getByTestId("map-node-list")).toContainText(
    "Preview localhost",
  );
  await mapPanel.getByText("Preview localhost:5177").hover();
  await mapPanel
    .getByRole("button", { name: "Close Preview localhost:5177" })
    .click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                tabs: Array<{ id: string }>;
                canvasState: {
                  nodes: Array<{
                    id: string;
                    type: string;
                    terminalTabId?: string;
                  }>;
                };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        const state = store?.getState();
        if (!state) return null;
        return {
          previewExists: state.canvasState.nodes.some(
            (node) => node.id === "service-preview-tab-preview-5177",
          ),
          terminalNodeExists: state.canvasState.nodes.some(
            (node) => node.id === "node-preview-terminal",
          ),
          terminalTabExists: state.tabs.some((tab) => tab.id === "tab-preview"),
        };
      }),
    )
    .toEqual({
      previewExists: false,
      terminalNodeExists: true,
      terminalTabExists: true,
    });
  await expect(
    mapPanel.getByTestId("map-node-list").locator(".workspace-sidebar-row"),
  ).toHaveCount(5);
  await expect(mapPanel.getByTestId("map-node-list")).not.toContainText(
    "Preview localhost",
  );
  await mapPanel
    .getByRole("button", { name: "Open http://localhost:5177 on map" })
    .click();
  await expect(
    mapPanel.getByTestId("map-local-service-action-status"),
  ).toHaveText("Map window opened");

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await expect(mapPanel.getByTestId("map-local-services")).toContainText(
    "1 detected",
  );
  await expect(mapPanel.getByTestId("map-local-service-row")).toContainText(
    "localhost:5177",
  );
  await expect(mapPanel.getByTestId("map-local-service-row")).toContainText(
    "Preview service",
  );
  await mapPanel.getByTestId("map-local-service-row").click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (
          window as typeof window & {
            __termfleetWorkspaceStore?: {
              getState: () => {
                canvasState: { selectedNodeId: string | null };
              };
            };
          }
        ).__termfleetWorkspaceStore;
        return store?.getState().canvasState.selectedNodeId;
      }),
    )
    .toBe("service-preview-tab-preview-5177");
});

test("map sidebar lists every visible map terminal even when a project filter is active", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.locator('.workspace-rail-button[aria-label="Map"]').click();

  await page.evaluate(() => {
    const store = (
      window as typeof window & {
        __termfleetWorkspaceStore?: {
          getState: () => {
            workspaceUiState: Record<string, unknown>;
          };
          setState: (state: Record<string, unknown>) => void;
        };
      }
    ).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");

    const tab = (id: string, groupId: string, cwd: string, paneId: string) => ({
      id,
      title: "Terminal",
      emoji: "[]",
      color: "#7aa2f7",
      groupId,
      initialCwd: cwd,
      terminals: [
        { id: `pty-${id}`, paneId, cols: 80, rows: 24, status: "running" },
      ],
      splitLayout: { id: paneId, type: "terminal" },
      activePaneId: paneId,
    });

    const groups = [
      {
        id: "group-termfleet",
        name: "termfleet",
        color: "#7aa2f7",
        projectRoot:
          "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
      },
      {
        id: "group-paperbot",
        name: "paper-bot",
        color: "#9ece6a",
        projectRoot:
          "/media/endlessblink/data/my-projects/ai-development/bots+automation/paper-bot",
      },
      {
        id: "group-bina",
        name: "bina-veze",
        color: "#bb9af7",
        projectRoot:
          "/media/endlessblink/data/my-projects/ai-development/web-dev/bina-veze",
      },
    ];

    store.setState({
      workspaceUiState: {
        ...store.getState().workspaceUiState,
        workspaceMode: "canvas",
        canvasSidebarCollapsed: false,
        primarySidebarCollapsed: false,
        primarySidebarPanel: "map",
      },
      groups,
      terminalGroups: groups,
      activeGroupFilter: "group-termfleet",
      activeGroupId: "group-termfleet",
      activeTabId: "tab-termfleet",
      tabs: [
        tab(
          "tab-termfleet",
          "group-termfleet",
          "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
          "pane-termfleet",
        ),
        tab(
          "tab-paperbot",
          "group-paperbot",
          "/media/endlessblink/data/my-projects/ai-development/bots+automation/paper-bot",
          "pane-paperbot",
        ),
        tab(
          "tab-bina",
          "group-bina",
          "/media/endlessblink/data/my-projects/ai-development/web-dev/bina-veze",
          "pane-bina",
        ),
      ],
      canvasState: {
        selectedNodeId: "node-termfleet",
        selectedNodeIds: ["node-termfleet"],
        viewport: { x: 0, y: 0, zoom: 0.7 },
        nodes: [
          {
            id: "node-termfleet",
            type: "terminal",
            title: "Terminal",
            terminalTabId: "tab-termfleet",
            terminalCwd:
              "/media/endlessblink/data/my-projects/ai-development/devops/termfleet",
            x: 0,
            y: 0,
            width: 620,
            height: 420,
          },
          {
            id: "node-paperbot",
            type: "terminal",
            title: "Terminal",
            terminalTabId: "tab-paperbot",
            terminalCwd:
              "/media/endlessblink/data/my-projects/ai-development/bots+automation/paper-bot",
            x: 660,
            y: 0,
            width: 620,
            height: 420,
          },
          {
            id: "node-bina",
            type: "terminal",
            title: "Terminal",
            terminalTabId: "tab-bina",
            terminalCwd:
              "/media/endlessblink/data/my-projects/ai-development/web-dev/bina-veze",
            x: 1320,
            y: 0,
            width: 620,
            height: 420,
          },
        ],
      },
    });
  });

  const mapPanel = page.locator('[aria-label="Operations panel"]');
  await expect(mapPanel.getByTestId("map-filter-all")).toContainText("3");
  // Match the ROWS, not any element with the text: the list also renders a
  // project group header carrying the same project name.
  const nodeRows = mapPanel
    .getByTestId("map-node-list")
    .locator(".workspace-sidebar-row");
  for (const name of ["termfleet", "paper-bot", "bina-veze"]) {
    await expect(nodeRows.filter({ hasText: name }).first()).toBeVisible();
  }
});

test("app styles never loop an animation forever (TF-015 software repaint cost)", () => {
  // Compositing is disabled on the desktop, so every animated frame repaints
  // the whole area under the element in software. Measured: a looping glow
  // over nine panes took the renderer from ~1% to ~87% of a core.
  const css = readFileSync(path.join(process.cwd(), "src/styles/global.css"), "utf8");
  expect(css.match(/animation[^;]*\binfinite\b/g) ?? []).toEqual([]);
});

test("card shadow stays blur-free (TF-015 software repaint cost)", () => {
  // Every map card and the workspace surface use --shadow-card. In software
  // drawing a blurred shadow is recomputed on every redraw; the 42px blur
  // roughly doubled map redraw time in the probe.
  const theme = readFileSync(path.join(process.cwd(), "src/styles/theme.css"), "utf8");
  const value = theme.match(/--shadow-card:\s*([^;]+);/)?.[1] ?? "";
  expect(value).not.toBe("");
  for (const layer of value.split(/,(?![^(]*\))/)) {
    const lengths = layer.trim().replace(/^inset\s+/, "").match(/-?\d*\.?\d+px|\b0\b/g) ?? [];
    expect(parseFloat(lengths[2] ?? "0"), `blur in "${layer.trim()}"`).toBe(0);
  }
});

test("dragging a map card applies at most one move per frame and lands on the release point (TF-015)", async ({ page }) => {
  // Every mousemove used to commit a store update that re-rendered the map,
  // sidebar and headers; with slow software repaints those updates queued and
  // the card trailed the pointer.
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.evaluate(() => {
    const store = (window as unknown as { __termfleetWorkspaceStore: { getState: () => Record<string, unknown>; setState: (s: Record<string, unknown>) => void } }).__termfleetWorkspaceStore;
    const tab = { id: "drag-tab", title: "Drag me", emoji: "[]", color: "#7aa2f7", groupId: null, initialCwd: "/tmp/drag",
      terminals: [{ id: "pty-drag", paneId: "pane-drag", cols: 80, rows: 24, status: "running" }],
      splitLayout: { id: "pane-drag", type: "terminal" }, activePaneId: "pane-drag" };
    store.setState({
      workspaceUiState: { ...(store.getState().workspaceUiState as object), workspaceMode: "canvas", primarySidebarPanel: "map" },
      tabs: [tab], activeTabId: "drag-tab",
      canvasState: { nodes: [{ id: "drag-node", type: "terminal", title: "Drag me", terminalTabId: "drag-tab", x: 40, y: 80, width: 820, height: 460 }],
        selectedNodeId: null, selectedNodeIds: [], viewport: { x: 0, y: 0, zoom: 1 } },
    });
  });
  const result = await page.evaluate(async () => {
    const store = (window as unknown as { __termfleetWorkspaceStore: { getState: () => { canvasState: { nodes: Array<{ id: string; x: number; y: number }> } }; subscribe: (fn: (s: unknown, p: unknown) => void) => () => void } }).__termfleetWorkspaceStore;
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    // The card's header row starts a card drag (the map background pans instead).
    const findHandle = () =>
      document.querySelector<HTMLElement>('[data-node-id="drag-node"] [data-header-version]') ??
      document.querySelector<HTMLElement>('[data-node-id="drag-node"] [data-testid="canvas-agent-status-block"]');
    for (let i = 0; i < 60 && !findHandle(); i += 1) await nextFrame();
    const handle = findHandle();
    if (!handle) throw new Error("no card drag handle");
    const box = handle.getBoundingClientRect();
    const x0 = box.left + 60, y0 = box.top + box.height / 2;
    const startX = store.getState().canvasState.nodes[0].x;
    handle.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: x0, clientY: y0, button: 0, buttons: 1 }));
    let moves = 0;
    let lastNodes = store.getState().canvasState.nodes;
    const unsubscribe = store.subscribe((state) => {
      const nodes = (state as { canvasState: { nodes: unknown } }).canvasState.nodes;
      if (nodes !== lastNodes) { moves += 1; lastNodes = nodes as typeof lastNodes; }
    });
    // 50 pointer moves inside one task, as a queued-up burst would arrive.
    for (let i = 1; i <= 50; i += 1) {
      document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: x0 + i * 5, clientY: y0, buttons: 1 }));
    }
    const movesInBurst = moves;
    await nextFrame(); await nextFrame();
    const movesAfterFrame = moves;
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: x0 + 250, clientY: y0 }));
    unsubscribe();
    return { movesInBurst, movesAfterFrame, moved: store.getState().canvasState.nodes[0].x - startX };
  });
  expect(result.movesInBurst).toBe(0);
  // One coalesced move, plus at most one bring-to-front reorder from the click.
  expect(result.movesAfterFrame).toBeLessThanOrEqual(2);
  expect(Math.abs(result.moved - 250)).toBeLessThanOrEqual(8);
});

test("large app surfaces stay solid, not gradients (TF-015 software repaint cost)", () => {
  // Real-app lab with the operator's map layout: removing big-surface gradients
  // cut the slowest full-window repaints from ~240 ms to ~55 ms (median of 6).
  const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
  const bigSurface = "linear-gradient(180deg, var(--surface-raised), var(--surface-wash))";
  for (const file of ["src/components/WorkspaceSurface.tsx", "src/components/MagicCanvas.tsx", "src/components/SplitPane.tsx"]) {
    expect(read(file), file).not.toContain(bigSurface);
  }
  expect(read("src/components/WorkspaceSurface.tsx")).not.toContain("radial-gradient(circle at 62% -18%");
  const terminalArea = read("src/styles/global.css").match(/\.terminal-area \{[^}]*\}/)?.[0] ?? "";
  expect(terminalArea).not.toContain("gradient(");
});
