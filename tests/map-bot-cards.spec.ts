import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { cardLine, placeBotCards, type BotCard } from "../src/components/MapBotCards";
import type { CanvasNode } from "../src/lib/types";

// R1-5: the bot card on the map (design D, approved by Noam 9 Dec 2026).
const NOW = 1_800_000_000_000;
const TAB = "11111111-2222-3333-4444-555555555555";
const term = (id: string, x: number, y: number, tab = TAB): CanvasNode =>
  ({ id, type: "terminal", title: id, x, y, width: 520, height: 330, terminalTabId: tab }) as CanvasNode;
const card = (over: Partial<BotCard>): BotCard => ({
  id: "story", name: "no-childerns-story", engine: "Claude", kind: "idle", line: "", steps: 0,
  startedAt: null, since: NOW - 3 * 60_000, usedPercent: 71, helpers: [], chat: "https://x.test/#story", ...over,
});

test("a bot with no helper on the map sits in a column right of everything", () => {
  const nodes = [term("a", 0, 100), term("b", 600, 40, "99999999-2222-3333-4444-555555555555")];
  const [first, second] = placeBotCards([card({}), card({ id: "coach" })], nodes);
  expect(first.x).toBe(1200);
  expect(first.y).toBe(40);
  expect(second.y).toBeGreaterThan(first.y + 100);
  expect(first.link).toBeNull();
});

test("a bot sits under the terminal helper it started, joined by a dashed link", () => {
  const nodes = [term("helper", 640, 80)];
  const [placed] = placeBotCards([card({ kind: "working", helpers: [{ pane: `terminal-${TAB}-pane-1`, title: "איור" }] })], nodes);
  expect(placed.x).toBe(640);
  expect(placed.y).toBe(80 + 330 + 48);
  expect(placed.link).toMatchObject({ y1: 410, y2: placed.y });
});

test("the line says what it does, what it waits for, or when it last answered", () => {
  expect(cardLine(card({ kind: "working", line: "בודק את האיור מול עמוד 1" }), NOW)).toBe("בודק את האיור מול עמוד 1");
  expect(cardLine(card({ kind: "needs-you", line: "מחכה לתשובה שלך" }), NOW)).toBe("מחכה לתשובה שלך");
  expect(cardLine(card({ kind: "idle" }), NOW)).toBe("ענה לך לפני 3 דקות");
  expect(cardLine(card({ kind: "failed" }), NOW)).toContain("נתקע");
});

test("the three states render like design D", async ({ page }) => {
  const theme = readFileSync(new URL("../src/styles/theme.css", import.meta.url), "utf8");
  const cards = [
    card({ id: "w", kind: "working", line: "בודק את האיור מול עמוד 1", steps: 2, startedAt: NOW - 134_000 }),
    card({ id: "n", kind: "needs-you", line: "איזו גרסה של כפולה 4 להמשיך?" }),
    card({ id: "i", kind: "idle" }),
  ];
  const placed = cards.map((c, i) => ({ card: c, x: 20, y: 20 + i * 140, link: null }));
  // Bundled for the browser with the app's own React, so the real component draws the cards.
  const bundle = await build({
    stdin: { contents: `import { createElement } from "react"; import { createRoot } from "react-dom/client"; import { BotCardsLayer } from "./src/components/MapBotCards";
      createRoot(document.getElementById("root")).render(createElement(BotCardsLayer, ${JSON.stringify({ placed, now: NOW })}));`, resolveDir: process.cwd(), loader: "tsx" },
    bundle: true, write: false, format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent",
  });
  await page.setViewportSize({ width: 440, height: 460 });
  await page.setContent(`<!doctype html><html><head><style>${theme}</style></head><body style="margin:0;background:#121211"><div id="root" style="position:relative"></div></body></html>`);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await expect(page.getByTestId("map-bot-card")).toHaveCount(3);
  await expect(page.locator('[data-bot-kind="needs-you"]')).toContainText("needs you");
  await expect(page.locator('[data-bot-kind="working"]')).toContainText("Claude · 2:14");
  await expect(page.locator('[data-bot-kind="idle"]')).toContainText("29% left");
  const shot = process.env.MAP_BOT_CARD_SHOT;
  if (shot) await page.screenshot({ path: shot });
});
