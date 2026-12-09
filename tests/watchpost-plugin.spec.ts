import { expect, test, type Page, type Route } from "@playwright/test";

// Watchpost plugin (Noam, 9 Dec 2026): optional, off by default, phone-first.
// Watchpost itself is faked at http://watchpost.test so the test never needs a real one.
const APP_URL = "http://127.0.0.1:5177/";
const WP = "http://watchpost.test";
const SHOTS = process.env.WATCHPOST_SHOTS_DIR;

type Posted = { path: string; body: unknown };

async function fakeWatchpost(page: Page, opts: { today404?: boolean } = {}) {
  const posted: Posted[] = [];
  let decisions = [
    { id: "fq:1", source: "factory_question", project: "TermFleet", task_id: "R1-3", title: "לאשר את טיוטת עמוד 4 של הסיפור?", body: "הבוט כתב את העמוד והכין תמונה. אחרי אישור הוא ממשיך לעמוד 5.", created_at: "2026-12-09T07:20:00Z" },
    { id: "fq:2", source: "approval", project: "Contractor", title: "לפרסם את הצעת המחיר?", created_at: "2026-12-09T08:00:00Z" },
    { id: "fq:3", source: "inbox", project: "Watchpost", title: "להריץ שוב את הגיבוי?", created_at: "2026-12-09T08:10:00Z" },
  ];
  const tasks = [
    { id: "R1-3", title: "בוט הסיפור: עמודים 4-6", status: "in_progress" },
    { id: "R1-5", title: "כרטיס בוט במפה", status: "review" },
    { id: "R1-8", title: "פלאגין Watchpost", status: "planned" },
  ];
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(body) });

  await page.route(`${WP}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (req.method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST" } });
    }
    if (req.method() === "POST") {
      posted.push({ path: path + url.search, body: req.postDataJSON() });
      const m = /^\/api\/decisions\/([^/]+)\/answer$/.exec(path);
      if (m) decisions = decisions.filter((d) => d.id !== decodeURIComponent(m[1]));
      const s = /^\/api\/task\/([^/]+)\/status$/.exec(path);
      if (s) { const t = tasks.find((x) => x.id === decodeURIComponent(s[1])); if (t) t.status = (req.postDataJSON() as { status: string }).status; }
      return json(route, 200, { ok: true });
    }
    if (path === "/api/today") {
      if (opts.today404) return json(route, 404, { error: "not found" });
      return json(route, 200, {
        audit: { at: "2026-12-09T01:17:00Z", summary: "", closed: 14, stuck: 2, created: 5, problems: 1 },
        items: [
          { id: "a", project: "TermFleet", kind: "task_done", title: "בוט הסיפור סיים עמוד 3", at: "2026-12-09T06:40:00Z" },
          { id: "b", project: "Contractor", kind: "task_new", title: "2 משימות חדשות", at: "2026-12-09T05:55:00Z" },
          { id: "c", project: "Watchpost", kind: "failure", title: "הגיבוי הלילי נכשל פעם אחת", at: "2026-12-09T01:17:00Z" },
        ],
      });
    }
    if (path === "/api/decisions") return json(route, 200, { decisions, pending: decisions.length });
    if (path === "/api/projects") return json(route, 200, { projects: [{ name: "TermFleet" }, { name: "Watchpost" }, { name: "Contractor" }] });
    if (path === "/api/project-tasks") return json(route, 200, { tasks });
    if (path === "/api/task-statuses") return json(route, 200, { statuses: [
      { value: "planned", label: "מתוכנן", open: true }, { value: "in_progress", label: "בעבודה", open: true },
      { value: "review", label: "לבדיקה", open: true }, { value: "done", label: "הושלם", open: false },
    ] });
    return json(route, 404, { error: "not found" });
  });
  return posted;
}

async function freshApp(page: Page, storage: Record<string, string>) {
  await page.goto(APP_URL, { waitUntil: "domcontentloaded" });
  await page.evaluate((s) => {
    localStorage.clear();
    localStorage.setItem("termfleet.workspace.v1", "{}"); // an existing user: every other add-on defaults on
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
  }, storage);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
}

const ON = { "termfleet.plugins.v1": JSON.stringify({ version: 1, enabled: { watchpost: true }, masterPlanProjects: {} }) };
const URL_SET = { "termfleet.watchpost.v1": JSON.stringify({ version: 1, url: WP, show: { today: true, decisions: true, tasks: true, factory: true } }) };

test("off by default, also for existing users, and listed in Add-ons", async ({ page }) => {
  await freshApp(page, {});
  await expect(page.getByTestId("wp-header-button")).toHaveCount(0);
  await page.getByRole("button", { name: "Settings" }).click();
  const row = page.getByTestId("settings-modal").getByTestId("plugin-row-watchpost");
  await expect(row).toBeVisible();
  await expect(row.getByRole("switch")).toHaveAttribute("aria-checked", "false");
  await row.getByRole("switch").click();
  await page.getByRole("button", { name: "סגור הגדרות" }).click();
  await expect(page.getByTestId("wp-header-button")).toBeVisible();
});

test.describe("on a phone screen", () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });

  test("today receipt, then decisions: stamp approves, reject and reply post answers", async ({ page }) => {
    const posted = await fakeWatchpost(page);
    await freshApp(page, { ...ON, ...URL_SET });
    await expect(page.getByTestId("wp-header-badge")).toHaveText("3");
    await page.getByTestId("wp-header-button").click();
    const panel = page.getByTestId("wp-panel");
    await expect(panel).toBeVisible();
    const box = await panel.boundingBox();
    expect(box?.width).toBe(390);

    const receipt = panel.getByTestId("wp-receipt");
    await expect(receipt).toContainText("קבלת הלילה");
    await expect(receipt).toContainText("14");
    await expect(panel.getByTestId("wp-pending-total")).toHaveText("3");
    await expect(panel).toContainText("הגיבוי הלילי נכשל פעם אחת");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-today.png` });

    await panel.getByTestId("wp-go-decisions").tap();
    await expect(panel.getByTestId("wp-ticket")).toContainText("לאשר את טיוטת עמוד 4");
    await expect(panel.getByTestId("wp-count")).toHaveText("1 מתוך 3");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-decisions.png` });

    await panel.getByTestId("wp-approve").tap();
    await expect(panel.getByTestId("wp-count")).toHaveText("1 מתוך 2");
    expect(posted[0]).toEqual({ path: "/api/decisions/fq%3A1/answer", body: { value: "approve" } });
    await expect(page.getByTestId("wp-header-badge")).toHaveText("2");

    await panel.getByTestId("wp-reject").tap();
    await expect(panel.getByTestId("wp-count")).toHaveText("1 מתוך 1");
    expect(posted[1]).toEqual({ path: "/api/decisions/fq%3A2/answer", body: { value: "reject" } });

    await panel.getByRole("button", { name: "תגובה" }).tap();
    await panel.getByRole("textbox", { name: "תגובה להחלטה" }).fill("רק אחרי 18:00");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-reply.png` });
    await panel.getByRole("button", { name: "שליחה" }).tap();
    await expect(panel.getByTestId("wp-no-decisions")).toBeVisible();
    expect(posted[2]).toEqual({ path: "/api/decisions/fq%3A3/answer", body: { value: "comment", text: "רק אחרי 18:00" } });
    await expect(page.getByTestId("wp-header-badge")).toHaveCount(0);
  });

  test("tasks by project: change status and comment", async ({ page }) => {
    const posted = await fakeWatchpost(page);
    await freshApp(page, { ...ON, ...URL_SET });
    await page.getByTestId("wp-header-button").click();
    const panel = page.getByTestId("wp-panel");
    await panel.getByTestId("wp-tab-tasks").tap();
    await expect(panel.getByRole("radio", { name: "TermFleet" })).toHaveAttribute("aria-checked", "true");
    await panel.getByTestId("wp-task-R1-5").tap();
    const sheet = panel.getByTestId("wp-task-sheet");
    await expect(sheet.getByRole("radio", { name: "לבדיקה" })).toHaveAttribute("aria-checked", "true");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/4-task.png` });
    await sheet.getByRole("radio", { name: "הושלם" }).tap();
    await expect(sheet.getByRole("radio", { name: "הושלם" })).toHaveAttribute("aria-checked", "true");
    expect(posted[0]).toEqual({ path: "/api/task/R1-5/status?project=TermFleet", body: { status: "done", why: "from TermFleet" } });
    await sheet.getByRole("textbox", { name: "תגובה למשימה" }).fill("נראה טוב בטלפון");
    await sheet.getByRole("button", { name: "שליחה" }).tap();
    await expect(sheet).toContainText("התגובה נשמרה");
    expect(posted[1]).toEqual({ path: "/api/task/R1-5/comment?project=TermFleet", body: { text: "נראה טוב בטלפון", by: "noam" } });
  });

  test("settings: address and what to show; plain states when Watchpost is missing or not updated", async ({ page }) => {
    await fakeWatchpost(page, { today404: true });
    await freshApp(page, ON);
    await page.getByTestId("wp-header-button").click();
    const panel = page.getByTestId("wp-panel");
    await expect(panel.getByTestId("wp-state-not-set-up")).toBeVisible();

    await panel.getByTestId("wp-open-settings").tap();
    await panel.getByTestId("wp-url").fill(WP);
    await panel.getByText("משימות לפי פרויקט").tap();
    await expect(panel.getByTestId("wp-show-tasks")).not.toBeChecked();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-settings.png` });
    await panel.getByTestId("wp-save").tap();
    await expect(panel.getByTestId("wp-tab-tasks")).toHaveCount(0);
    await expect(panel.getByTestId("wp-state-not-ready")).toBeVisible();

    await panel.getByTestId("wp-tab-factory").tap();
    await expect(panel).toHaveCount(0);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("termfleet.watchpost.v1") || "{}"));
    expect(saved.url).toBe(WP);
    expect(saved.show.tasks).toBe(false);
  });
});
