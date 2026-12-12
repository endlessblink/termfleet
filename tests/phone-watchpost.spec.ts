import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Watchpost on the phone (Noam 10 Dec 2026, R-89268): the page the phone server ships, exactly as committed, at phone size.
// The phone server is faked here; termcontrol/test/watchpost-http.test.mjs covers the real one.
const BASE = "http://phone.test";
const APP = path.resolve("termcontrol/app");
const SHOTS = process.env.WATCHPOST_SHOTS_DIR;
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml" };

type Ask = { method: string; path: string; body?: unknown };

async function openPhonePage(page: Page, opts: { key?: string; signedIn?: boolean; down?: boolean } = {}) {
  const asks: Ask[] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let decisions = [
    { id: "fq:1", source: "factory_question", project: "TermFleet", task_id: "R1-3", title: "לאשר את טיוטת עמוד 4 של הסיפור?", body: "הבוט כתב את העמוד והכין תמונה.", created_at: "2026-12-09T07:20:00Z" },
    { id: "fq:2", source: "approval", project: "Contractor", title: "לפרסם את הצעת המחיר?", created_at: "2026-12-09T08:00:00Z" },
  ];
  await page.route(`${BASE}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/watchpost/request") {
      if (opts.signedIn === false) return route.fulfill({ status: 401, json: { error: "unauthorised" } });
      const ask = route.request().postDataJSON() as Ask;
      asks.push(ask);
      const p = new URL(ask.path, BASE).pathname;
      const reply = (status: number, body: unknown) => route.fulfill({ json: { status, body: JSON.stringify(body), base: "http://wp.test", source: "agent.env", key: opts.key ?? "ok" } });
      if (opts.down) return route.fulfill({ json: { status: 0, body: "", base: "http://wp.test", source: "agent.env", key: "ok" } });
      const answered = /^\/api\/decisions\/([^/]+)\/answer$/.exec(p);
      if (answered) { decisions = decisions.filter((d) => d.id !== decodeURIComponent(answered[1])); return reply(200, { ok: true }); }
      if (p === "/api/decisions") return reply(200, { decisions, pending: decisions.length });
      if (p === "/api/today") return reply(200, { audit: { at: "2026-12-09T01:17:00Z", summary: "", closed: 14, stuck: 2, created: 5, problems: 1 }, items: [{ id: "a", project: "TermFleet", kind: "task_done", title: "בוט הסיפור סיים עמוד 3", at: "2026-12-09T06:40:00Z" }] });
      if (p === "/api/projects") return reply(200, { projects: [{ name: "TermFleet" }] });
      if (p === "/api/project-tasks") return reply(200, { tasks: [{ id: "R1-5", title: "כרטיס בוט במפה", status: "in-progress" }] });
      if (p === "/api/task-statuses") return reply(200, { statuses: [{ value: "in-progress", label: "בעבודה", open: true }, { value: "done", label: "הושלם", open: false }] });
      return reply(404, { error: "not found" });
    }
    if (!url.pathname.startsWith("/app/")) return route.fulfill({ contentType: "text/html", body: `<p>${url.pathname}</p>` });
    const file = path.join(APP, url.pathname.slice(5));
    return fs.existsSync(file) ? route.fulfill({ contentType: TYPES[path.extname(file)], body: fs.readFileSync(file) }) : route.fulfill({ status: 404 });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/app/watchpost/index.html`, { waitUntil: "commit" });
  return { asks, errors };
}

const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };

test("the phone page shows the panel, fits the screen, and has no factory tab", async ({ page }) => {
  const { errors } = await openPhonePage(page);
  const panel = page.locator(".wp-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByText("בוט הסיפור סיים עמוד 3")).toBeVisible();
  await shot(page, "phone-1-today");
  const box = (await panel.boundingBox())!;
  expect(Math.round(box.width)).toBe(390);
  expect(Math.round(box.height)).toBe(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.getByTestId("wp-tab-factory")).toHaveCount(0);
  // The ship, same file and place as every phone screen (/app/boat.svg, 32x32, 16px from the start edge); no visible "Watchpost" word.
  const logo = page.locator(".wp-logo");
  await expect(logo).toHaveAttribute("src", "/app/boat.svg");
  const lb = (await logo.boundingBox())!;
  expect([Math.round(lb.width), Math.round(lb.height), Math.round(lb.y), Math.round(390 - lb.x - lb.width)]).toEqual([32, 32, 28, 16]);
  expect(await page.locator(".wp-head h1").evaluate((el) => el.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.fonts.check("16px Rubik", "א"))).toBe(true);
  expect(errors).toEqual([]);
});

test("a decision is answered through the phone server", async ({ page }) => {
  const { asks } = await openPhonePage(page);
  await page.getByTestId("wp-tab-decisions").click();
  await expect(page.getByText("לאשר את טיוטת עמוד 4 של הסיפור?")).toBeVisible();
  await shot(page, "phone-2-decisions");
  await page.getByTestId("wp-approve").first().click();
  await expect.poll(() => asks.filter((a) => a.method === "POST").length).toBe(1);
  expect(asks.find((a) => a.method === "POST")!.path).toBe("/api/decisions/fq%3A1/answer");
});

test("signed out goes to sign-in; close goes back to the chats", async ({ page }) => {
  await openPhonePage(page);
  await page.locator(".wp-close").click();
  await page.waitForURL(`${BASE}/`);
  await page.unrouteAll();
  await openPhonePage(page, { signedIn: false });
  await page.waitForURL(`${BASE}/login`);
});

test("the committed page is the built page", () => {
  test.setTimeout(240_000);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "phone-watchpost-"));
  try {
    execFileSync("npx", ["vite", "build", "--config", "vite.phone-watchpost.config.ts", "--outDir", out, "--emptyOutDir"], { stdio: "pipe" });
    const committed = path.join(APP, "watchpost");
    expect(fs.readdirSync(committed).sort()).toEqual(fs.readdirSync(out).sort());
    for (const f of fs.readdirSync(out)) expect(fs.readFileSync(path.join(committed, f)).equals(fs.readFileSync(path.join(out, f))), `${f} is stale: run npm run build:phone-watchpost`).toBe(true);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});
