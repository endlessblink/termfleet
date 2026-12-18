import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

const root = fs.realpathSync(process.argv[2] || "termcontrol/app");
const out = path.resolve(process.argv[3] || "journey-results");
fs.mkdirSync(out, { recursive: true });
const run = randomUUID();
const artifacts = new Map();
const hash = (data) => createHash("sha256").update(data).digest("hex");
const index = fs.readFileSync(path.join(root, "index.html"));
const origin = "https://journey.invalid";
const loading = [
  "temporary-outage", "network-drop", "invalid-list", "terminal-outage",
  "slow-terminals", "slow-extras", "denied", "access-expired",
];
const cases = process.argv[4] === "--loading-only" ? loading : [
  ...loading,
  "select",
  "create",
  "deliver",
  "queue",
  "checklist",
  "attachment",
  "answer",
  "retry",
  "reload",
  "lost-ack",
  "stop",
  "stop-error",
  "empty",
  "list-error",
];
const report = {
  run,
  runner: hash(fs.readFileSync(new URL(import.meta.url))),
  target: root === fs.realpathSync("termcontrol/app") ? "checkout" : "external",
  revision: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  index: hash(index),
  expected: cases.length * 2,
  results: [],
  gaps: [
    "native terminal reconnect",
    "real provider",
    "physical phone",
    "human readability",
  ],
};
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.TF_PRIVATE_CHROMIUM_EXECUTABLE,
});
async function check(name, width) {
  const context = await browser.newContext({
    serviceWorkers: "block",
    locale: "he-IL",
    viewport: { width, height: width === 390 ? 844 : 900 },
    hasTouch: width === 390,
    isMobile: width === 390,
  });
  const p = await context.newPage();
  p.setDefaultTimeout(3000);
  const id = "aaaaaaaaaaaa",
    words = "בדיקה " + run.slice(0, 8),
    answer = "תוצאת הבדיקה התקבלה";
  const row = {
    name,
    width,
    steps: [],
    attempts: [],
    errors: 0,
    status: "unknown",
  };
  report.results.push(row);
  const working = name.startsWith("stop") || name === "queue";
  const bot = {
    id,
    name: "עוזר לבדיקה",
    provider: "claude",
    helpers: [],
    state: working ? "working" : "idle",
    lastMessageAt: Date.now(),
  };
  const messages = [
    {
      id: "initial",
      role: "bot",
      text: "כאן מתחילה הבדיקה",
      at: Date.now() - 5000,
    },
  ];
  if (name === "answer")
    messages.push({
      id: "question",
      role: "bot",
      text: "",
      question: { text: "האם להמשיך?", options: ["כן להמשיך", "ביטול"] },
      at: Date.now(),
    });
  if (name === "checklist")
    messages.push({
      id: "choices",
      role: "bot",
      text: "",
      at: Date.now(),
      checklist: {
        title: "מה לבדוק?",
        rows: [
          { label: "ראשון", checked: false },
          { label: "שני", checked: false },
        ],
      },
    });
  let recovered = false,
    lists = 0,
    stops = 0,
    created = false;
  const saved = new Map();
  p.on("pageerror", () => row.errors++);
  await context.routeWebSocket("**/*", (ws) => ws.close());
  await context.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      q = url.pathname;
    if (url.origin !== origin) return route.abort();
    const ok = (json) => route.fulfill({ json });
    const fail = () =>
      route.fulfill({ status: 503, json: { ok: false, error: "unavailable" } });
    if (q === "/")
      return route.fulfill({ contentType: "text/html", body: index });
    if (!q.startsWith("/api/")) {
      const file = path.resolve(root, q.replace(/^\/(app\/)?/, ""));
      if (
        !fs.existsSync(file) ||
        !fs.realpathSync(file).startsWith(root + path.sep) ||
        !fs.statSync(file).isFile()
      )
        return route.fulfill({ status: 404 });
      const body = fs.readFileSync(file);
      artifacts.set(q, hash(body));
      return route.fulfill({
        path: file,
        ...(/\.m?js$/.test(q) ? { contentType: "text/javascript" } : {}),
      });
    }
    if (req.method() !== "GET") {
      if (q === "/api/bots") {
        created = true;
        bot.name = req.postDataJSON().name;
        return ok({ ok: true, bot });
      }
      if (q === "/api/bot/stop") {
        stops++;
        if (name === "stop-error" && !recovered) return fail();
        bot.state = "idle";
        return ok({ ok: true });
      }
      if (q !== "/api/bot/send") return ok({ ok: true });
      const b = req.postDataJSON();
      row.steps.push("request received");
      row.attempts.push({
        request: b.sendId ? hash(b.sendId) : null,
        attempt: row.attempts.length + 1,
        correctBot: b.id === id,
        question: b.answerTo === "question",
        selection:
          b.listTo === "choices" &&
          b.choices?.checked?.[0] === true &&
          b.choices.checked[1] === false,
        attachment: b.images?.length === 1,
      });
      if (
        (name === "reload" && !recovered) ||
        (name === "retry" && row.attempts.length === 1)
      )
        return fail();
      if (!saved.has(b.sendId)) {
        const message = {
          id: randomUUID(),
          sendId: b.sendId,
          role: "operator",
          text: b.text,
          status: working ? "queued" : "done",
          at: Date.now(),
        };
        saved.set(b.sendId, message);
        row.steps.push("saved");
        messages.push(message);
        if (!working)
          messages.push({
            id: randomUUID(),
            role: "bot",
            text: answer,
            at: Date.now() + 1,
          });
      }
      if (name === "lost-ack" && row.attempts.length === 1)
        return route.abort();
      return ok({ ok: true, message: saved.get(b.sendId) });
    }
    if (q === "/api/panes" && name === "terminal-outage") return fail();
    if ((q === "/api/panes" && name === "slow-terminals") ||
        (name === "slow-extras" && ["/api/rooms", "/api/waiting", "/api/list-folders"].includes(q)))
      await new Promise(resolve => setTimeout(resolve, 2500));
    if (q === "/api/bots") {
      lists++;
      if (name === "temporary-outage" && lists === 1) return fail();
      if (name === "network-drop" && lists === 1) return route.abort();
      if (name === "invalid-list" && lists === 1) return ok({ bots: {} });
      if (name === "denied" || name === "access-expired")
        return route.fulfill({status: name === "denied" ? 403 : 401, json: {}});
      if (name === "list-error" && !recovered) return fail();
    }
    if (q === "/api/bot")
      return ok({
        bot,
        messages,
        requirements: [],
        asks: [],
        tryNow: [],
        details: {},
      });
    return ok({
      ok: true,
      bots: name === "empty" ? [] : [bot],
      groups: [],
      panes: [],
      folders: [],
      skills: [],
      routines: [],
      asks: [],
      items: [],
      terminals: [],
    });
  });
  const body = () => p.locator("body").innerText();
  const step = (s) => row.steps.push(s);
  const judge = (condition, reason) => {
    row.status = condition ? "pass" : "fail";
    if (!condition) row.reason = reason;
  };
  try {
    await p.addInitScript(() =>
      localStorage.setItem("termcontrol-fleet-tab", "bots"),
    );
    const home = loading.includes(name) || ["select", "create", "empty", "list-error"].includes(name);
    step(home ? "open list" : "open conversation");
    await p.goto(origin + (home ? "" : "/#bot:" + id), {
      waitUntil: "domcontentloaded",
    });
    await p.waitForTimeout(550);
    if (loading.includes(name)) {
      step("check bot list without manual recovery");
      const denied = ["denied", "access-expired"].includes(name);
      if (!denied)
        await p.locator(".bot-row:visible").first().waitFor({ timeout: 950 }).catch(() => {});
      const visible = await p.locator(".bot-row:visible").count();
      const transient = ["temporary-outage", "network-drop", "invalid-list"].includes(name);
      row.listReads = lists;
      judge(denied ? lists === 1 && visible === 0 :
        visible > 0 && (!transient || lists >= 2), "automatic loading or access boundary failed");
    } else if (name === "empty" || name === "list-error") {
      if (!lists) throw Error("no list request");
      row.screen = hash(await body());
      judge(
        name === "empty"
          ? (await p
              .locator(
                ".new-bot:visible,.fleet-new-bot:visible,.head-new:visible",
              )
              .count()) > 0
          : /שגיאה|לא ניתן|נכשל|לנסות שוב|בעיה|לא הצלחנו|retry|error/i.test(
              await body(),
            ),
        "missing list state",
      );
    } else if (name === "create") {
      step("create new bot");
      const add = p.locator(".new-bot:visible,.fleet-new-bot:visible").first();
      if (await add.count()) await add.click();
      else {
        await p.locator(".head-new").click();
        await p
          .locator(".fleet-menu")
          .getByText("בוט חדש", { exact: true })
          .click();
      }
      await p.locator("dialog input[name=name]").fill("עוזר חדש");
      for (let i = 0; i < 3 && !created; i++) {
        await p
          .locator("dialog .room-next:visible,dialog .room-create:visible")
          .first()
          .click();
        await p.waitForTimeout(250);
      }
      judge(
        created && (await body()).includes("עוזר חדש"),
        "creation did not open correct bot",
      );
    } else if (name === "select") {
      step("select bot");
      if (width === 390) await p.locator(".bot-row").first().click();
      await p.getByText(messages[0].text, { exact: true }).first().waitFor();
      judge(
        p.url().includes(id) ||
          (await p.locator("textarea:visible").count()) > 0,
        "conversation not open",
      );
    } else if (name.startsWith("stop")) {
      step("stop active work");
      const stop = p.locator('button.send[aria-label="עצירה"]:visible').first();
      await stop.click();
      await p.waitForTimeout(5000);
      if (!stops) throw Error("no stop request");
      judge(
        name === "stop"
          ? !(await stop.count())
          : (await stop.isEnabled()) &&
              /שגיאה|נכשל|לא ניתן|לא הצלחנו|שוב/.test(await body()),
        "stop state or recovery missing",
      );
    } else {
      step(name === "answer" ? "answer question" : "send message");
      if (name === "checklist") {
        step("choose first row");
        await p.locator(".bot-list input[type=checkbox]").first().check();
        await p.locator(".bot-list-send").click();
      } else if (name === "answer") {
        if (await p.locator(".wm-rest:visible").count())
          await p.locator(".wm-rest:visible").first().click();
        await p.getByText("כן להמשיך", { exact: true }).first().click();
      } else {
        if (name === "attachment") {
          step("attach synthetic screenshot");
          const buffer = await p.screenshot({
            clip: { x: 0, y: 0, width: 32, height: 32 },
          });
          await p.locator("input.bot-files").setInputFiles({
            name: "fixture.png",
            mimeType: "image/png",
            buffer,
          });
          await p.locator(".bot-pics .bot-pic").first().waitFor();
        }
        await p.locator("textarea:visible").last().fill(words);
        await p.locator("button.send:visible").last().click();
      }
      await p.waitForTimeout(650);
      if (!row.attempts.length) throw Error("no send request");
      if (name === "retry") {
        step("retry failed send");
        await p.getByText("שליחה חוזרת", { exact: true }).first().click();
        await p.waitForTimeout(550);
      }
      if (["reload", "lost-ack", "queue", "deliver", "retry"].includes(name)) {
        if (name === "reload")
          await p.locator("textarea:visible").last().fill("טיוטה אחרת");
        step("reopen conversation");
        await p.reload({ waitUntil: "domcontentloaded" });
        await p.waitForTimeout(850);
      }
      const visible = await body(),
        attempts = row.attempts;
      row.saved = saved.size;
      if (name === "reload")
        judge(
          visible.includes(words) ||
            (await p
              .locator("textarea")
              .evaluateAll(
                (els, v) => els.some((e) => e.value.includes(v)),
                words,
              )),
          "failed message lost on reload",
        );
      else
        judge(
          saved.size === 1 &&
            attempts.every(
              (a) =>
                a.correctBot && a.request && a.request === attempts[0].request,
            ) &&
            (name !== "retry" || attempts.length === 2) &&
            (name !== "answer" || attempts[0].question) &&
            (name !== "checklist" || attempts[0].selection) &&
            (name !== "attachment" || attempts[0].attachment) &&
            (name === "queue"
              ? visible.includes(words)
              : visible.split(answer).length === 2),
          "request identity or visible result missing",
        );
    }
    if (
      row.status === "pass" &&
      ["reload", "stop-error", "list-error"].includes(name)
    ) {
      row.beforeRecovery = width + "-" + name + "-before.png";
      row.beforeHash = hash(
        await p.screenshot({ path: path.join(out, row.beforeRecovery) }),
      );
      recovered = true;
      if (name === "reload") {
        step("retry recovered text without replacing a later draft");
        if (row.attempts.length !== 1) throw Error("automatic replay");
        await p.locator("[data-resend]:visible").first().click();
        await p.getByText(answer, { exact: true }).first().waitFor();
        await p.reload({ waitUntil: "domcontentloaded" });
        await p.getByText(answer, { exact: true }).first().waitFor();
        row.saved = saved.size;
        judge(
          row.attempts.length === 2 &&
            row.attempts[0].request &&
            row.attempts[0].request === row.attempts[1].request &&
            row.attempts.every((a) => a.correctBot) &&
            saved.size === 1 &&
            !(await p.locator("[data-resend]").count()) &&
            (await p.locator("textarea:visible").last().inputValue()) ===
              "טיוטה אחרת",
          "retry changed identity or lost draft",
        );
      } else if (name === "stop-error") {
        step("retry stop after service returns");
        if (stops !== 1) throw Error("automatic stop retry");
        const stop = p
          .locator('button.send[aria-label="עצירה"]:visible')
          .first();
        await stop.click();
        await stop.waitFor({ state: "hidden", timeout: 7000 });
        judge(
          stops === 2 && !(await p.locator(".sendstate.err").count()),
          "stop recovery failed",
        );
      } else {
        step("retry the unavailable list in place");
        const retry = p.locator("[data-retry-bots]:visible");
        const guidance = p.locator(".blank-pane p:visible");
        if (
          (await retry.count()) !== 1 ||
          (width === 1440 &&
            !/אינה זמינה|unavailable/i.test(await guidance.innerText()))
        ) {
          judge(false, "list recovery unavailable or misleading");
        } else {
          await retry.click();
          await p.locator(".bot-row").first().waitFor();
          judge(
            !(await retry.count()) &&
              !(await body()).includes("לא ניתן לטעון את הבוטים"),
            "stale list error",
          );
        }
      }
    }
    if ((await body()).includes(answer)) step("result visible");
    row.fontViolations = await p.evaluate(async () => {
      await document.fonts.ready;
      return [...document.body.querySelectorAll("*")].filter(el =>
        el.getClientRects().length && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) &&
        !/sans-serif|system-ui|Rubik|Arial/i.test(getComputedStyle(el).fontFamily)
      ).map(el => el.tagName + "." + el.className).slice(0, 8);
    });
    if (row.fontViolations.length) judge(false, "non sans-serif text");
    row.overflow = await p.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    if (row.errors || row.overflow > 1)
      judge(false, "page error or horizontal overflow");
  } catch (e) {
    row.status = "unknown";
    row.reason = e.name + " at " + row.steps.at(-1);
  } finally {
    row.image = width + "-" + name + ".png";
    row.sha256 = hash(await p.screenshot({ path: path.join(out, row.image) }));
    await context.close();
    console.log(width, name, row.status, row.reason || "");
  }
}
try {
  for (const width of [390, 1440])
    for (const name of width === 390 ? cases : [...cases].reverse())
      await check(name, width);
} finally {
  await browser.close();
  report.assets = Object.fromEntries(artifacts);
  fs.writeFileSync(
    path.join(out, "results.json"),
    JSON.stringify(report, null, 2),
  );
}
if (
  report.results.length !== report.expected ||
  report.results.some((r) => r.status !== "pass")
)
  process.exitCode = 1;
