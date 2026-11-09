import { expect, test } from "@playwright/test";

// S2.89 — pixel proof: a Hebrew word is drawn right to left in the real canvas renderer.
test.use({
  viewport: { width: 1440, height: 920 },
  launchOptions: {
    executablePath: "/usr/bin/chromium",
    args: ["--disable-crash-reporter", "--disable-crashpad", "--disable-gpu"],
  },
});

test("the first Hebrew letter of a word is drawn in the last column of its run", async ({ page }) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });

  const out = await page.evaluate(async () => {
    const { GlyphAtlas, measureCell } = await import("/src/lib/fontAtlas.ts");
    const { renderSnapshot, sizeCanvasToGrid, DEFAULT_THEME } = await import("/src/lib/gridRenderer.ts");
    const dpr = 2;
    const metrics = measureCell('"Geist Mono", monospace', 14, dpr, 1.2);
    const cellW = Math.round(metrics.cellWidth * dpr);
    const cellH = Math.round(metrics.cellHeight * dpr);
    const cell = (c: string) => ({ c, fg: "#ffffff", bg: "#000000" });
    const draw = (chars: string[]) => {
      const atlas = new GlyphAtlas(metrics);
      const canvas = document.createElement("canvas");
      document.body.appendChild(canvas);
      const ctx = sizeCanvasToGrid(canvas, atlas, chars.length, 1, dpr);
      renderSnapshot(ctx, atlas, {
        cols: chars.length, rows: 1, cursor: { col: 0, line: 0 }, altScreen: false, cursorVisible: false,
        cells: [chars.map(cell)],
      }, dpr, DEFAULT_THEME);
      return (col: number) => Array.from(ctx.getImageData(col * cellW, 0, cellW, cellH).data);
    };
    const alone = draw(["א", " ", " "])(0); // reference tile for א, identity position
    const word = draw(["א", "ב", "ג"]); // logical order: א first
    const same = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
    return { firstInLastColumn: same(word(2), alone), firstInFirstColumn: same(word(0), alone) };
  });

  expect(out.firstInLastColumn).toBe(true);
  expect(out.firstInFirstColumn).toBe(false);
});
