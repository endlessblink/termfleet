import { expect, test } from "@playwright/test";

// TC-017e — reflow sizing + map-mode CSS transform safety.
//
// (1) computeGridSize derives cols/rows from a pixel box and clamps to >=1.
// (2) Because the renderer targets a plain DOM canvas backing store, applying a
//     CSS transform (as the zoom/pan map does) does NOT alter the rendered
//     pixels and never touches GTK — the property native VTE could not provide.

test.use({
  viewport: { width: 1440, height: 920 },
  launchOptions: {
    executablePath: "/usr/bin/chromium",
    args: ["--disable-crash-reporter", "--disable-crashpad", "--disable-gpu"],
  },
});

test("reflow sizing and CSS-transform-independent rendering", async ({ page }) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });

  const result = await page.evaluate(async () => {
    const { GlyphAtlas, measureCell } = await import("/src/lib/fontAtlas.ts");
    const { computeGridSize, renderSnapshot, sizeCanvasToGrid, DEFAULT_THEME } = await import(
      "/src/lib/gridRenderer.ts"
    );

    const dpr = 2;
    const metrics = measureCell('"Geist Mono", monospace', 14, dpr, 1.2);

    // (1) sizing math
    const fit = computeGridSize(
      80 * metrics.cellWidth + 5,
      24 * metrics.cellHeight + 3,
      metrics.cellWidth,
      metrics.cellHeight,
    );
    const collapsed = computeGridSize(0, 0, metrics.cellWidth, metrics.cellHeight);

    // (2) transform independence: render a red cell, snapshot pixels, apply a
    // CSS transform, and re-read the backing store — must be byte-identical.
    const atlas = new GlyphAtlas(metrics);
    const cols = 3;
    const rows = 1;
    const snapshot = {
      cols,
      rows,
      cursor: { col: 0, line: 0 },
      altScreen: false,
      cursorVisible: false,
      cells: [
        [
          { c: "X", fg: "#cd0000", bg: "#000000" },
          { c: " ", fg: "#d0d0d0", bg: "#000000" },
          { c: " ", fg: "#d0d0d0", bg: "#000000" },
        ],
      ],
    };
    const canvas = document.createElement("canvas");
    document.body.appendChild(canvas);
    const ctx = sizeCanvasToGrid(canvas, atlas, cols, rows, dpr);
    renderSnapshot(ctx, atlas, snapshot, dpr, DEFAULT_THEME);

    const before = Array.from(
      ctx.getImageData(0, 0, canvas.width, canvas.height).data.slice(0, 4096),
    );
    const beforeBacking = { w: canvas.width, h: canvas.height };

    // Simulate map-mode placement.
    canvas.style.transform = "scale(2.4) translate(40px, 18px)";
    canvas.style.transformOrigin = "top left";

    const after = Array.from(
      ctx.getImageData(0, 0, canvas.width, canvas.height).data.slice(0, 4096),
    );
    const afterBacking = { w: canvas.width, h: canvas.height };

    let identical = before.length === after.length;
    for (let i = 0; identical && i < before.length; i += 1) {
      if (before[i] !== after[i]) identical = false;
    }

    return { fit, collapsed, identical, beforeBacking, afterBacking };
  });

  // Sizing: floor-fit and minimum clamp.
  expect(result.fit).toEqual({ cols: 80, rows: 24 });
  expect(result.collapsed).toEqual({ cols: 1, rows: 1 });

  // Transform did not change the backing store size or pixels.
  expect(result.afterBacking).toEqual(result.beforeBacking);
  expect(result.identical).toBe(true);
});

// TC-047 — only a true ALT-SCREEN TUI on the map freezes + clips (reflowing one
// fragments it into wreckage). Everything else reflows — including primary-screen
// agents that enable mouse-report (Claude/Codex inline); freezing those strands
// the grid small inside a larger node with a black band below.
test("only alt-screen map nodes freeze; everything else reflows", async ({ page }) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });

  const r = await page.evaluate(async () => {
    const { mapNodeLayoutMode } = await import("/src/lib/gridRenderer.ts");
    const { isReflowSafeAgentTui } = await import("/src/lib/agentTui.ts");
    return {
      nonAltReflows: mapNodeLayoutMode({ altScreenOnMap: false }),
      altScreenFreezes: mapNodeLayoutMode({ altScreenOnMap: true }),
      agentTuiReflows: mapNodeLayoutMode({ altScreenOnMap: true, reflowSafeTui: true }),
      opencodeByCommand: isReflowSafeAgentTui({ command: "opencode" }),
      opencodeByPath: isReflowSafeAgentTui({ command: "/home/me/.opencode/bin/opencode --model x" }),
      opencodeByProvider: isReflowSafeAgentTui({ command: "bash -l", provider: "opencode" }),
      zellijStaysFrozen: isReflowSafeAgentTui({ command: "zellij attach" }),
      claudeNotClaimed: isReflowSafeAgentTui({ command: "claude", provider: "claude" }),
    };
  });

  expect(r.nonAltReflows).toBe("reflow");
  expect(r.altScreenFreezes).toBe("freeze");
  // OpenCode's TUI repaints its whole frame on SIGWINCH (verified against a real
  // PTY), so it must track the node instead of freezing at a stale size.
  expect(r.agentTuiReflows).toBe("reflow");
  expect(r.opencodeByCommand).toBe(true);
  expect(r.opencodeByPath).toBe(true);
  expect(r.opencodeByProvider).toBe(true);
  expect(r.zellijStaysFrozen).toBe(false);
  expect(r.claudeNotClaimed).toBe(false);
});

test("frozen map grids cover grown cards without shrinking either working dimension", async ({ page }) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    const { mapNodeGridSize, sizeCanvasToGrid } = await import("/src/lib/gridRenderer.ts");
    const { GlyphAtlas, measureCell } = await import("/src/lib/fontAtlas.ts");
    const current = { cols: 120, rows: 30 };
    const cases = [{ cols: 150, rows: 45 }, { cols: 80, rows: 24 }, { cols: 80, rows: 45 }];
    const sizes = cases.map(size => mapNodeGridSize(size, current, true));
    const metrics = measureCell('monospace', 14, 1, 1.2);
    const atlas = new GlyphAtlas(metrics);
    const shell = document.createElement("div");
    shell.style.cssText = "position:relative;overflow:hidden";
    document.body.appendChild(shell);
    const canvas = document.createElement("canvas");
    shell.appendChild(canvas);
    const covers = sizes.map((size, i) => {
      shell.style.width = `${cases[i].cols * metrics.cellWidth}px`;
      shell.style.height = `${cases[i].rows * metrics.cellHeight}px`;
      sizeCanvasToGrid(canvas, atlas, size.cols, size.rows, 1);
      return canvas.clientWidth >= shell.clientWidth && canvas.clientHeight >= shell.clientHeight;
    });
    return { sizes, covers, normal: mapNodeGridSize(cases[1], current, false) };
  });
  expect(result.sizes).toEqual([{ cols: 150, rows: 45 }, { cols: 120, rows: 30 }, { cols: 120, rows: 45 }]);
  expect(result.covers).toEqual([true, true, true]);
  expect(result.normal).toEqual({ cols: 80, rows: 24 });
});
