// The bottom bar in plain words (approved chat design, 17 Nov 2026): one quiet line, and it speaks up only when there is
// something the person can do. These check the sentences themselves; the bar only draws what they return.
import { expect, test } from "@playwright/test";
import { healthItems, healthLine } from "../src/lib/statusHealth";

const calm = { running: 3, reconnected: 0, stopped: 0, ended: 0, busy: false };

test("all is well reads as one quiet line with nothing to act on", () => {
  const line = healthLine(healthItems(calm));
  expect(line).toEqual({ text: "Everything is running", attention: false });
  expect(healthLine(healthItems({ ...calm, running: 0 }))).toEqual({ text: "Everything is running", attention: false });
});

test("one stopped terminal says what happened and offers the one real action", () => {
  const items = healthItems({ ...calm, stopped: 1 });
  expect(items[0]).toEqual({
    key: "stopped",
    text: "1 terminal stopped.",
    attention: true,
    action: { kind: "show-stopped", label: "Show it" },
  });
  expect(healthLine(items)).toEqual({
    text: "1 terminal stopped",
    attention: true,
    action: { kind: "show-stopped", label: "Show it" },
  });
});

test("two things that need the person become a count, and the list keeps them first", () => {
  const items = healthItems({ running: 3, reconnected: 2, stopped: 1, ended: 0, busy: true });
  expect(healthLine(items)).toEqual({ text: "2 things need you", attention: true });
  expect(items.map((item) => item.key)).toEqual(["stopped", "busy", "running", "reconnected"]);
  expect(items.map((item) => item.text)).toEqual([
    "1 terminal stopped.",
    "This computer is very busy, so things may feel slow.",
    "3 terminals are running.",
    "2 terminals came back by themselves after the restart. Nothing to do.",
  ]);
});

type TestStore = {
  getState: () => { workspaceUiState: Record<string, unknown>; activeTabId: string };
  setState: (state: Record<string, unknown>) => void;
};

async function openWith(page: import("@playwright/test").Page, statuses: string[]) {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => localStorage.removeItem("terminal-workspace.v1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate((statuses) => {
    const store = (window as typeof window & { __termfleetWorkspaceStore?: TestStore }).__termfleetWorkspaceStore;
    if (!store) throw new Error("TermFleet test store is unavailable");
    const tab = (status: string, index: number) => ({
      id: `t${index}`,
      title: `Shell ${index}`,
      emoji: "[]",
      color: "#7aa2f7",
      groupId: null,
      initialCwd: `/tmp/t${index}`,
      terminals: [{ id: `pty-t${index}`, paneId: `pane-t${index}`, cols: 80, rows: 24, status }],
      splitLayout: { id: `pane-t${index}`, type: "terminal" },
      activePaneId: `pane-t${index}`,
    });
    store.setState({
      workspaceUiState: { ...store.getState().workspaceUiState, workspaceMode: "split" },
      tabs: statuses.map(tab),
      activeTabId: "t0",
      activeTerminalId: "pty-t0",
    });
  }, statuses);
}

const shot = async (page: import("@playwright/test").Page, name: string, height: number) => {
  const dir = process.env.TC_SHOT_DIR;
  if (!dir) return;
  const size = page.viewportSize() ?? { width: 1280, height: 720 };
  await page.screenshot({ path: `${dir}/${name}.png`, clip: { x: size.width - 520, y: size.height - height, width: 520, height } });
};

test("the bar shows one quiet line when every terminal is running", async ({ page }) => {
  await openWith(page, ["running", "running", "running"]);
  const health = page.getByTestId("statusbar-health");
  await expect(health).toHaveText("Everything is running");
  await expect(health).not.toHaveClass(/attention/);
  await shot(page, "statusbar-1-all-well", 64);
});

test("a stopped terminal is named in plain words, and Show it opens that terminal", async ({ page }) => {
  await openWith(page, ["running", "reconnected", "failed"]);
  const health = page.getByTestId("statusbar-health");
  await expect(health).toHaveText("1 terminal stoppedShow it");
  await expect(health).toHaveClass(/attention/);
  await shot(page, "statusbar-2-one-thing", 64);
  await health.click();
  const list = page.getByTestId("statusbar-health-list");
  await expect(list).toContainText("1 terminal stopped.");
  await expect(list).toContainText("1 terminal is running.");
  await expect(list).toContainText("1 terminal came back by itself after the restart. Nothing to do.");
  await expect(list.locator("details")).not.toHaveAttribute("open", "");
  await shot(page, "statusbar-3-opened", 300);
  // The technical words stay reachable for screen readers and the older checks.
  await expect(page.getByTestId("statusbar-recovery-summary")).toContainText("1 failed");
  await list.getByRole("button", { name: "Show it" }).click();
  await expect(list).toHaveCount(0);
  const active = await page.evaluate(
    () => (window as typeof window & { __termfleetWorkspaceStore?: TestStore }).__termfleetWorkspaceStore?.getState().activeTabId,
  );
  expect(active).toBe("t2");
});

test("terminals that came back or ended on their own never raise the line", () => {
  const items = healthItems({ running: 1, reconnected: 1, stopped: 0, ended: 2, busy: false });
  expect(healthLine(items).attention).toBe(false);
  expect(items.map((item) => item.text)).toEqual([
    "1 terminal is running.",
    "1 terminal came back by itself after the restart. Nothing to do.",
    "2 terminals have ended.",
  ]);
  expect(items.every((item) => !/pty|stale|reconnected|pressure/i.test(item.text))).toBe(true);
});
