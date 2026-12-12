import { expect, test, type Page, type Route } from "@playwright/test";

// Watchpost plugin (Noam, 9 Dec 2026): optional, off by default, phone-first.
// Watchpost itself is faked at http://watchpost.test so the test never needs a real one.
const APP_URL = "http://127.0.0.1:5177/";
const WP = "http://watchpost.test";
const SHOTS = process.env.WATCHPOST_SHOTS_DIR;

type Posted = { path: string; body: unknown };

async function fakeWatchpost(page: Page, opts: { today404?: boolean; requestCheck?: unknown } = {}) {
  const posted: Posted[] = [];
  let decisions = [
    { id: "fq:1", source: "factory_question", project: "TermFleet", task_id: "R1-3", title: "לאשר את טיוטת עמוד 4 של הסיפור?", body: "הבוט כתב את העמוד והכין תמונה. אחרי אישור הוא ממשיך לעמוד 5.", created_at: "2026-12-09T07:20:00Z" },
    { id: "fq:2", source: "approval", project: "Contractor", title: "לפרסם את הצעת המחיר?", created_at: "2026-12-09T08:00:00Z" },
    { id: "fq:3", source: "inbox", project: "Watchpost", title: "להריץ שוב את הגיבוי?", options: [{ value: "approve", label: "אישור" }, { value: "reject", label: "דחייה" }], created_at: "2026-12-09T08:10:00Z" },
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
        audit: { at: "2026-12-09T01:17:00Z", summary: "בדיקה לילית: 6 דברים לבדוק, 3 חדשים. אחד נפתר מאז הפעם הקודמת.", closed: 0, stuck: 0, created: 0, problems: 0 },
        items: [
          { id: "z", project: "flow-state", kind: "task_new", title: "Canvas groups disappeared after 🔄 restart into v1.4.229 (BUG-1899 boot-load class; DB rows intact, display-side)", at: "2026-12-09T07:40:00Z" },
          { id: "a", project: "TermFleet", kind: "task_done", title: "בוט הסיפור סיים עמוד 3", at: "2026-12-09T06:40:00Z" },
          { id: "b", project: "Contractor", kind: "task_new", title: "2 משימות חדשות", at: "2026-12-09T05:55:00Z" },
          { id: "c", project: "Watchpost", kind: "failure", title: "הגיבוי הלילי נכשל פעם אחת", at: "2026-12-09T01:17:00Z" },
        ],
      });
    }
    if (path === "/api/request-check") return opts.requestCheck ? json(route, 200, opts.requestCheck) : json(route, 404, {});
    if (path === "/api/decisions") return json(route, 200, { decisions, pending: decisions.length });
    if (path === "/api/projects") return json(route, 200, { projects: [{ name: "TermFleet" }, { name: "Watchpost" }, { name: "Contractor" }, { name: "Empty", task_count: 0 }] });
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

  test("home shows only what needs Noam: waiting decisions, then quiet links; approve, later, reply post answers", async ({ page }) => {
    const posted = await fakeWatchpost(page);
    await freshApp(page, { ...ON, ...URL_SET });
    await expect(page.getByTestId("wp-header-badge")).toHaveText("3");
    await page.getByTestId("wp-header-button").click();
    const panel = page.getByTestId("wp-panel");
    await expect(panel).toBeVisible();
    expect((await panel.boundingBox())?.width).toBe(390);

    // Noam 12 Dec: "still super cluttered". One screen: the decisions, then links to the rest. No inner tabs.
    await expect(panel.getByTestId("wp-status")).toHaveText("3 החלטות מחכות לך");
    await expect(panel.getByTestId("wp-ticket")).toHaveCount(3);
    await expect(panel.locator(".wp-tabs")).toHaveCount(0);
    await expect(panel.getByTestId("wp-tab-tasks")).toBeVisible();
    await expect(panel).not.toContainText("BUG-1910");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-home.png` });

    await panel.getByTestId("wp-approve").first().tap();
    expect(posted[0]).toEqual({ path: "/api/decisions/fq%3A1/answer", body: { value: "approve" } });
    await expect(page.getByTestId("wp-header-badge")).toHaveText("2");
    await expect(panel.getByTestId("wp-ticket")).toHaveCount(2);

    await panel.getByTestId("wp-later").first().tap();
    await expect(panel.getByTestId("wp-ticket")).toHaveCount(1);
    expect(posted[1]).toEqual({ path: "/api/decisions/fq%3A2/answer", body: { value: "later" } });

    await panel.getByTestId("wp-reply").tap();
    await panel.getByRole("textbox", { name: "תגובה להחלטה" }).fill("רק אחרי 18:00");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-reply.png` });
    await panel.getByTestId("wp-send-reply").tap();
    await expect(panel.getByTestId("wp-status")).toHaveText("אין החלטות שמחכות לך");
    expect(posted[2]).toEqual({ path: "/api/decisions/fq%3A3/answer", body: { value: "comment", text: "רק אחרי 18:00" } });
    await expect(page.getByTestId("wp-header-badge")).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-home-calm.png` });

    // What happened today: one plain line per item, the night audit as one sentence.
    await panel.getByTestId("wp-tab-today").tap();
    await expect(panel.getByTestId("wp-receipt")).toContainText("6 דברים לבדוק");
    await expect(panel).not.toContainText("AUDIT");
    await expect(panel.getByText("Canvas groups disappeared after restart into v1.4.229", { exact: true })).toBeVisible();
    await expect(panel).not.toContainText("🔄");
    const row = panel.getByTestId("wp-today").locator(".wp-row-m b").first();
    expect(await row.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(24);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/4-today.png` });
    await panel.getByTestId("wp-back").tap();
    await expect(panel.getByTestId("wp-home")).toBeVisible();
  });

  test("the nightly requests check sits on top: one green line when all is fine, the misses and stuck ones otherwise, nothing when old", async ({ page }) => {
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 21, 0).toISOString();
    await fakeWatchpost(page, { requestCheck: { date: today, checked_at: at, requests: 13, tracked: 13, added: [], stuck: [] } });
    await freshApp(page, { ...ON, ...URL_SET });
    await page.getByTestId("wp-header-button").click();
    const panel = page.getByTestId("wp-panel");
    const rc = panel.getByTestId("wp-request-check");
    await expect(rc).toContainText("13 בקשות, כולן במעקב. שום דבר לא תקוע.");
    await expect(rc).toContainText("21:00");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/8-requests-fine.png` });

    await page.unrouteAll();
    await fakeWatchpost(page, { requestCheck: { date: today, checked_at: at, requests: 13, tracked: 11,
      added: [{ title: "להציג את הבדיקה היומית בטאב Watchpost" }, { title: "לוגו קטן זהה בכל המסכים" }],
      stuck: [{ title: "בוט הסיפור: עמודים 4-6", note: "בעבודה, בלי התקדמות מאתמול" }] } });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByTestId("wp-header-button").click();
    await expect(rc).toContainText("13 בקשות. 2 לא נרשמו, הוספתי אותן עכשיו:");
    await expect(rc.locator(".wp-accent")).toHaveText("2 לא נרשמו");
    await expect(rc).toContainText("נוספה עכשיו");
    await expect(rc).toContainText("לא זזו יותר מיום");
    await expect(rc).toContainText("בעבודה, בלי התקדמות מאתמול");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/9-requests-missed.png` });

    await page.unrouteAll();
    await fakeWatchpost(page, { requestCheck: { date: "2020-01-01", requests: 3, tracked: 3 } });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByTestId("wp-header-button").click();
    await expect(panel.getByTestId("wp-status")).toBeVisible();
    await expect(rc).toHaveCount(0);
  });

  test("reject sits behind reply", async ({ page }) => {
    const posted = await fakeWatchpost(page);
    await freshApp(page, { ...ON, ...URL_SET });
    await page.getByTestId("wp-header-button").click();
    const panel = page.getByTestId("wp-panel");
    await panel.getByTestId("wp-reply").first().tap();
    await panel.getByTestId("wp-reject").tap();
    expect(posted[0]).toEqual({ path: "/api/decisions/fq%3A1/answer", body: { value: "reject" } });
  });

  test("tasks: project picker with search and recents, open tasks grouped, status and comment saved together", async ({ page }) => {
    const posted = await fakeWatchpost(page);
    await freshApp(page, { ...ON, ...URL_SET });
    await page.getByTestId("wp-header-button").click();
    const panel = page.getByTestId("wp-panel");
    await panel.getByTestId("wp-tab-tasks").tap();
    await expect(panel.getByTestId("wp-project-pick")).toContainText("TermFleet");
    await expect(panel.getByTestId("wp-project-pick")).toContainText("3 פתוחות");
    await expect(panel.getByRole("heading", { name: /בעבודה/ })).toBeVisible();
    await expect(panel).not.toContainText("R1-5");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-tasks.png` });

    await panel.getByTestId("wp-project-pick").tap();
    const picker = panel.getByTestId("wp-project-sheet");
    await expect(picker.getByRole("option", { name: "Empty" })).toHaveCount(0); // no task list, no row
    await picker.getByTestId("wp-project-search").fill("cont");
    await expect(picker.getByRole("option")).toHaveCount(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/6-picker.png` });
    await picker.getByRole("option", { name: "Contractor" }).tap();
    await expect(panel.getByTestId("wp-project-pick")).toContainText("Contractor");
    await panel.getByTestId("wp-project-pick").tap();
    await expect(panel.getByTestId("wp-project-sheet").getByText("אחרונים")).toBeVisible();
    await panel.getByTestId("wp-project-sheet").getByRole("option", { name: "TermFleet" }).tap();

    await panel.getByTestId("wp-task-R1-5").tap();
    const sheet = panel.getByTestId("wp-task-sheet");
    await expect(sheet.getByRole("radio", { name: "לבדיקה" })).toHaveAttribute("aria-checked", "true");
    await sheet.getByRole("radio", { name: "הושלם" }).tap();
    await sheet.getByRole("textbox", { name: "תגובה למשימה" }).fill("נראה טוב בטלפון");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/7-task.png` });
    await sheet.getByTestId("wp-task-save").tap();
    await expect(sheet).toHaveCount(0);
    expect(posted[0]).toEqual({ path: "/api/task/R1-5/status?project=TermFleet", body: { status: "done", why: "from TermFleet" } });
    expect(posted[1]).toEqual({ path: "/api/task/R1-5/comment?project=TermFleet", body: { text: "נראה טוב בטלפון", by: "noam" } });
    await expect(panel.getByTestId("wp-task-R1-5")).toHaveCount(0); // done is closed, so it leaves the list
  });

  test("settings: address and what to show; plain states when Watchpost is missing or not updated", async ({ page }) => {
    await fakeWatchpost(page, { today404: true });
    await freshApp(page, ON);
    await page.getByTestId("wp-header-button").click();
    const panel = page.getByTestId("wp-panel");
    await expect(panel.getByTestId("wp-state-not-set-up")).toBeVisible();

    await panel.getByTestId("wp-open-settings").tap();
    await panel.getByTestId("wp-url").fill(WP);
    await panel.getByTestId("wp-show-tasks").tap();
    await expect(panel.getByTestId("wp-show-tasks")).toHaveAttribute("aria-checked", "false");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-settings.png` });
    await panel.getByTestId("wp-save").tap();
    await expect(panel.getByTestId("wp-tab-tasks")).toHaveCount(0);
    await panel.getByTestId("wp-tab-today").tap();
    await expect(panel.getByTestId("wp-state-not-ready")).toBeVisible();
    await panel.getByTestId("wp-back").tap();

    await panel.getByTestId("wp-tab-factory").tap();
    await expect(panel).toHaveCount(0);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("termfleet.watchpost.v1") || "{}"));
    expect(saved.url).toBe(WP);
    expect(saved.show.tasks).toBe(false);
  });
});
