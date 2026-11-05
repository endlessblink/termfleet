import { expect, test } from "@playwright/test";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  childLinkSegments,
  childStartupCommand,
  managedChildLaunch,
  verifyManagedChildSession,
  MAX_CHILDREN_PER_PARENT,
  requestIdOf,
  mergeEarlierSessions,
  parseChildRequest,
  parseRuntimePaneId,
  planChildLaunch,
} from "../src/lib/childTerminals";
import type { CanvasNode } from "../src/lib/types";

// FEATURE-64: a parent agent's request becomes a visible child terminal only when
// it is well-formed, names a pane that is open right now, and is not a repeat.
const tabId = "11111111-1111-4111-8111-111111111111";
const paneId = "22222222-2222-4222-8222-222222222222";
const parentPaneId = `terminal-${tabId}-${paneId}`;
const now = 1_800_000_000_000;
const good = {
  version: 1,
  requestId: "req-0001-abcd",
  parentPaneId,
  provider: "claude",
  task: "Write tests for the export dialog",
  createdAt: now - 1000,
};
const size = { width: 600, height: 400 };
const parentNode = {
  id: `terminal-map-${tabId}`,
  type: "terminal",
  title: "parent",
  x: 100,
  y: 100,
  width: 600,
  height: 400,
  terminalTabId: tabId,
} as CanvasNode;
const parentTab = { id: tabId, groupId: null, initialCwd: "/work" };

test("the pane id every terminal carries names its tab and pane", () => {
  expect(parseRuntimePaneId(parentPaneId)).toEqual({ tabId, paneId });
  expect(parseRuntimePaneId("terminal-abc")).toBeNull();
  expect(parseRuntimePaneId(undefined)).toBeNull();
});

test("a well-formed request is accepted", () => {
  const parsed = parseChildRequest(JSON.stringify(good), now);
  expect(parsed.ok).toBe(true);
});

test("malformed, stale, or unsafe requests are refused with a reason", () => {
  const cases: Array<[Record<string, unknown> | string, string]> = [
    ["{not json", "not-json"],
    // Oct 7 handoff capsule: version 3 is now the protected "handoff" kind, so the
    // first unknown version is 4; a bare v3 without a hash-bound descriptor is
    // refused, and a v1/v2 request cannot smuggle a handoff prompt or descriptor.
    [{ ...good, version: 4 }, "unsupported-version"],
    [{ ...good, version: 3 }, "bad-handoff-descriptor"],
    [{ ...good, version: 3, kind: "handoff", replace: true }, "bad-handoff-descriptor"],
    [{ ...good, kind: "handoff" }, "handoff-requires-version-3"],
    [{ ...good, task: "TermFleet handoff v1 {}\nread it" }, "handoff-requires-version-3"],
    [{ ...good, requestId: "../../etc" }, "bad-request-id"],
    [{ ...good, parentPaneId: "pane-1" }, "bad-parent-pane-id"],
    [{ ...good, provider: "bash -c rm" }, "unsupported-provider"],
    [{ ...good, task: "   " }, "missing-task"],
    [{ ...good, task: "x".repeat(4001) }, "task-too-long"],
    [{ ...good, cwd: "relative/dir" }, "bad-cwd"],
    [{ ...good, createdAt: now - 10 * 60_000 }, "expired"],
  ];
  for (const [value, reason] of cases) {
    const raw = typeof value === "string" ? value : JSON.stringify(value);
    expect(parseChildRequest(raw, now), reason).toEqual({ ok: false, reason });
  }
});

test("a request from a pane that is not open is refused", () => {
  const parsed = parseChildRequest(JSON.stringify(good), now);
  if (!parsed.ok) throw new Error("fixture");
  expect(planChildLaunch({ request: parsed.request, tabs: [], nodes: [], size })).toEqual({
    ok: false,
    reason: "unknown-parent",
  });
});

test("the child card goes directly under the parent and covers nothing", () => {
  const parsed = parseChildRequest(JSON.stringify(good), now);
  if (!parsed.ok) throw new Error("fixture");
  const plan = planChildLaunch({ request: parsed.request, tabs: [parentTab], nodes: [parentNode], size });
  if (!plan.ok) throw new Error(plan.reason);
  expect(plan.link).toEqual({ parentPaneId, parentTabId: tabId, requestId: good.requestId });
  expect(plan.placement.y).toBeGreaterThanOrEqual(parentNode.y + parentNode.height);
  expect(plan.placement.x).toBe(parentNode.x);
});

test("the same request never launches twice, and a parent has a child limit", () => {
  const parsed = parseChildRequest(JSON.stringify(good), now);
  if (!parsed.ok) throw new Error("fixture");
  const child = (requestId: string) => ({
    id: requestId,
    groupId: null,
    childOf: { parentPaneId, parentTabId: tabId, requestId },
  });
  expect(
    planChildLaunch({
      request: parsed.request,
      tabs: [parentTab, child(good.requestId)] as never,
      nodes: [parentNode],
      size,
    }),
  ).toEqual({ ok: false, reason: "duplicate-request" });
  const many = Array.from({ length: MAX_CHILDREN_PER_PARENT }, (_, index) => child(`other-${index}`));
  expect(
    planChildLaunch({ request: parsed.request, tabs: [parentTab, ...many] as never, nodes: [parentNode], size }),
  ).toEqual({ ok: false, reason: "too-many-children" });
});

test("the map draws one edge-to-edge line from a parent card to each of its children", () => {
  const childTabId = "33333333-3333-4333-8333-333333333333";
  const childNode = { ...parentNode, id: `terminal-map-${childTabId}`, x: 740, terminalTabId: childTabId } as CanvasNode;
  const tabs = [
    { id: tabId },
    { id: childTabId, childOf: { parentPaneId, parentTabId: tabId, requestId: "req-0001-abcd" } },
    { id: "orphan", childOf: { parentPaneId, parentTabId: "gone", requestId: "req-0002-abcd" } },
  ];
  expect(childLinkSegments(tabs as never, [parentNode, childNode])).toEqual([
    { id: childTabId, x1: 700, y1: 300, x2: 740, y2: 300 },
  ]);
});

test("a rejected request still names its id so the waiting command hears back", () => {
  expect(requestIdOf(JSON.stringify({ ...good, provider: "nope" }))).toBe(good.requestId);
  expect(requestIdOf("not json")).toBeNull();
  expect(requestIdOf(JSON.stringify({ requestId: "../../etc" }))).toBeNull();
});

const CLI = join(process.cwd(), "scripts", "termfleet-child.mjs");

function beat(dataHome: string) {
  const dir = join(dataHome, "terminal-workspace", "child-requests");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".listener"), String(Date.now()));
  return dir;
}

function runCli(args: string[], env: Record<string, string>, preload?: string) {
  const child = spawn(process.execPath, [...(preload ? ["--require", preload] : []), CLI, ...args], { env: { ...process.env, ...env } });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => (stdout += chunk));
  child.stderr.on("data", (chunk) => (stderr += chunk));
  const done = new Promise<number>((resolveExit) => child.on("close", (code) => resolveExit(code ?? -1)));
  return { done: async () => ({ code: await done, stdout, stderr }) };
}

test("the spawn command hands a request to the app and prints the app's answer", async () => {
  const dataHome = mkdtempSync(join(tmpdir(), "tf-child-"));
  const dir = beat(dataHome);
  // Synthetic pane identity must use synthetic process authority too: the test
  // runner may itself live under a shared Codex server with an unrelated chat.
  const preload = join(dataHome, "isolated-proc.cjs");
  writeFileSync(preload, `
    const fs = require("node:fs");
    const { syncBuiltinESMExports } = require("node:module");
    const root = ${JSON.stringify(join(dataHome, "proc"))};
    fs.mkdirSync(root + "/" + process.pid, { recursive: true });
    fs.writeFileSync(root + "/" + process.pid + "/stat", process.pid + " (node) S 0 1 1");
    for (const name of ["readFileSync", "readlinkSync", "readdirSync"]) {
      const original = fs[name];
      fs[name] = (path, ...args) => original(typeof path === "string" && path.startsWith("/proc/") ? root + path.slice(5) : path, ...args);
    }
    syncBuiltinESMExports();
  `);
  const run = runCli(["spawn", "--provider", "claude", "--task", "Write tests", "--cwd", "/work", "--timeout", "10"], {
    XDG_DATA_HOME: dataHome,
    TERMFLEET_PANE_ID: parentPaneId,
  }, preload);
  let requestFile: string | undefined;
  for (let i = 0; i < 80 && !requestFile; i += 1) {
    requestFile = existsSync(dir) ? readdirSync(dir).find((name) => name.endsWith(".request.json")) : undefined;
    if (!requestFile) await new Promise((wait) => setTimeout(wait, 50));
  }
  if (!requestFile) throw new Error("no request written");
  const raw = readFileSync(join(dir, requestFile), "utf8");
  const parsed = parseChildRequest(raw);
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) return;
  expect(parsed.request).toMatchObject({ parentPaneId, provider: "claude", task: "Write tests", cwd: "/work" });
  writeFileSync(
    join(dir, `${parsed.request.requestId}.result.json`),
    JSON.stringify({ requestId: parsed.request.requestId, ok: true, childPaneId: "terminal-x-y" }),
  );
  const { code, stdout } = await run.done();
  expect(code).toBe(0);
  expect(JSON.parse(stdout)).toMatchObject({ ok: true, childPaneId: "terminal-x-y" });
  expect(readdirSync(dir).filter((name) => name !== ".listener")).toEqual([requestFile]);
  rmSync(dataHome, { recursive: true, force: true });
});

test("a request nobody picks up is withdrawn, so no terminal pops up later by surprise", async () => {
  const dataHome = mkdtempSync(join(tmpdir(), "tf-child-"));
  beat(dataHome);
  const { code, stderr } = await runCli(["spawn", "--provider", "shell", "--task", "ls", "--timeout", "0.5"], {
    XDG_DATA_HOME: dataHome,
    TERMFLEET_PANE_ID: parentPaneId,
  }).done();
  expect(code).toBe(2);
  expect(stderr).toContain("did not take the request");
  expect(readdirSync(join(dataHome, "terminal-workspace", "child-requests")).filter((name) => name !== ".listener")).toEqual([]);
  rmSync(dataHome, { recursive: true, force: true });
});

test("outside any pane the spawn becomes a top-level instance with no parent link", async () => {
  const dataHome = mkdtempSync(join(tmpdir(), "tf-child-"));
  const dir = beat(dataHome);
  const run = runCli(["spawn", "--provider", "claude", "--task", "Hello", "--timeout", "5"], {
    XDG_DATA_HOME: dataHome,
    TERMFLEET_PANE_ID: "",
  });
  let requestFile: string | undefined;
  for (let i = 0; i < 80 && !requestFile; i += 1) {
    requestFile = readdirSync(dir).find((name) => name.endsWith(".request.json"));
    if (!requestFile) await new Promise((wait) => setTimeout(wait, 50));
  }
  if (!requestFile) throw new Error("no request written");
  const parsed = parseChildRequest(readFileSync(join(dir, requestFile), "utf8"));
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) return;
  expect(parsed.request.parentPaneId).toBeUndefined();
  const plan = planChildLaunch({ request: parsed.request, tabs: [], nodes: [], size });
  expect(plan.ok).toBe(true);
  writeFileSync(join(dir, `${parsed.request.requestId}.result.json`), JSON.stringify({ ok: true }));
  expect((await run.done()).code).toBe(0);
  rmSync(dataHome, { recursive: true, force: true });
});

test("a long prompt travels as a private file, not on the command line", async () => {
  const dataHome = mkdtempSync(join(tmpdir(), "tf-child-"));
  const dir = beat(dataHome);
  const promptFile = join(dataHome, "prompt.md");
  writeFileSync(promptFile, "Do the thing.\n".repeat(500));
  const run = runCli(["spawn", "--provider", "claude", "--task-file", promptFile, "--timeout", "5"], { XDG_DATA_HOME: dataHome });
  let requestFile: string | undefined;
  for (let i = 0; i < 80 && !requestFile; i += 1) {
    requestFile = readdirSync(dir).find((name) => name.endsWith(".request.json"));
    if (!requestFile) await new Promise((wait) => setTimeout(wait, 50));
  }
  if (!requestFile) throw new Error("no request written");
  const parsed = parseChildRequest(readFileSync(join(dir, requestFile), "utf8"));
  if (!parsed.ok) throw new Error(parsed.reason);
  expect(parsed.request.task).toMatch(/^Read .*child-tasks\/.*\.md and carry out/);
  expect(parsed.request.task.length).toBeLessThan(300);
  writeFileSync(join(dir, `${parsed.request.requestId}.result.json`), JSON.stringify({ ok: true }));
  await run.done();
  // The card's Goal comes from --goal, carried in front of the pointer.
  const goalRun = runCli(["spawn", "--provider", "claude", "--task-file", promptFile, "--goal", "Fix the silent search failures", "--timeout", "5"], { XDG_DATA_HOME: dataHome });
  let goalFile: string | undefined;
  for (let i = 0; i < 80 && !goalFile; i += 1) {
    goalFile = readdirSync(dir).find((name) => name.endsWith(".request.json") && name !== requestFile);
    if (!goalFile) await new Promise((wait) => setTimeout(wait, 50));
  }
  if (!goalFile) throw new Error("no goal request written");
  const withGoal = parseChildRequest(readFileSync(join(dir, goalFile), "utf8"));
  if (!withGoal.ok) throw new Error(withGoal.reason);
  expect(withGoal.request.task).toMatch(/^Goal: Fix the silent search failures\nFull instructions: Read .*child-tasks\/.*\.md and carry out/);
  writeFileSync(join(dir, `${withGoal.request.requestId}.result.json`), JSON.stringify({ ok: true }));
  await goalRun.done();
  rmSync(dataHome, { recursive: true, force: true });
});

test("--help and --version never start the app, and a silent listener fails fast with the reason", async () => {
  const help = await runCli(["--help"], {}).done();
  expect(help.code).toBe(0);
  expect(help.stdout).toContain("usage:");
  expect((await runCli(["--version"], {}).done()).stdout).toMatch(/^\d+\.\d+\.\d+/);
  const dataHome = mkdtempSync(join(tmpdir(), "tf-child-"));
  const started = Date.now();
  const silent = await runCli(["spawn", "--provider", "shell", "--task", "ls", "--no-start-app"], { XDG_DATA_HOME: dataHome }).done();
  expect(silent.code).toBe(3);
  expect(silent.stderr).toMatch(/not running|not listening/);
  expect(Date.now() - started).toBeLessThan(10_000);
  rmSync(dataHome, { recursive: true, force: true });
});

test("legacy startup commands remain available to existing manual and native lanes", () => {
  expect(childStartupCommand("claude", "Fix the dialog")).toBe(`claude 'Fix the dialog'; exec "\${SHELL:-bash}" -l`);
  expect(childStartupCommand("codex", "it's done")).toBe(`codex 'it'\\''s done'; exec "\${SHELL:-bash}" -l`);
  expect(childStartupCommand("opencode", "x")).toBe(`opencode --prompt 'x'; exec "\${SHELL:-bash}" -l`);
  expect(childStartupCommand("shell", "echo hi")).toBe(`echo hi; exec "\${SHELL:-bash}" -l`);
});

test("new managed helpers send a typed task without a fallback shell or interpolation", () => {
  const task="it's literal; $(touch /tmp/never-run)\nsecond line";
  expect(managedChildLaunch("codex",task)).toEqual({version:1,provider:"codex",task});
  expect(managedChildLaunch("claude",task,"haiku")).toEqual({version:1,provider:"claude",task,model:"haiku"});
  expect(managedChildLaunch("opencode",task)).toEqual({version:1,provider:"opencode",task});
  expect(managedChildLaunch("shell","echo hi")).toBeNull();
});

test("managed card admission refuses old daemon summaries and ambiguous or ended runs", () => {
  const row={id:"pane",pid:42,runtimeRunId:"00000000-0000-4000-8000-000000000001",managedAgentProvider:"codex",lastExit:null};
  expect(verifyManagedChildSession([row],"pane","codex")).toBe(true);
  for(const rows of [[{...row,managedAgentProvider:undefined}],[{...row,runtimeRunId:undefined}],
    [{...row,pid:null}],[{...row,lastExit:{code:0}}],[{...row,managedAgentProvider:"claude"}],[row,row],[]]) {
    expect(verifyManagedChildSession(rows,"pane","codex")).toBe(false);
  }
});

// Noam 2026-10-24: "קלוד מאבד טוקנים ... אין routing למודלים זולים", "לא רוצה הארדקודינג!!!". A Claude
// helper starts on the model its task needs unless --model names another; the model is a name only.
test("a Claude helper starts on the model its task needs, or the one it was given", async () => {
  expect(childStartupCommand("claude", "Fix the dialog", undefined, "haiku")).toBe(`claude --model 'haiku' --permission-mode acceptEdits 'Fix the dialog'; exec "\${SHELL:-bash}" -l`);
  expect(childStartupCommand("claude", "Fix the dialog", undefined, "sonnet")).toBe(`claude --model 'sonnet' 'Fix the dialog'; exec "\${SHELL:-bash}" -l`);
  expect(childStartupCommand("codex", "x", undefined, "haiku")).toBe(`codex 'x'; exec "\${SHELL:-bash}" -l`);
  expect(parseChildRequest(JSON.stringify({ ...good, model: "opus" }), now)).toMatchObject({ ok: true, request: { model: "opus" } });
  expect(parseChildRequest(JSON.stringify({ ...good, model: "opus; rm -rf ~" }), now)).toEqual({ ok: false, reason: "bad-model" });
  expect(parseChildRequest(JSON.stringify({ ...good, provider: "codex", model: "opus" }), now)).toEqual({ ok: false, reason: "bad-model" });
  const dataHome = mkdtempSync(join(tmpdir(), "tf-child-"));
  const dir = beat(dataHome);
  const seen: Record<string, unknown>[] = [];
  const cases: [string, string[]][] = [
    ["Check the status of the daemon and list open terminals", []],
    ["Fix the bug in the save button", []],
    ["Design the architecture for a multi-file refactor of the sync engine", []],
    ["Design the architecture for a multi-file refactor of the sync engine", ["--model", "haiku"]],
  ];
  for (const [task, extra] of cases) {
    const run = runCli(["spawn", "--provider", "claude", "--task", task, "--timeout", "5", ...extra], { XDG_DATA_HOME: dataHome, TERMFLEET_PANE_ID: "" });
    let file: string | undefined;
    for (let i = 0; i < 80 && !file; i += 1) {
      file = readdirSync(dir).find((name) => name.endsWith(".request.json") && !seen.some((r) => `${r.requestId}.request.json` === name));
      if (!file) await new Promise((wait) => setTimeout(wait, 50));
    }
    if (!file) throw new Error("no request written");
    const parsed = parseChildRequest(readFileSync(join(dir, file), "utf8"));
    if (!parsed.ok) throw new Error(parsed.reason);
    seen.push(parsed.request as unknown as Record<string, unknown>);
    writeFileSync(join(dir, `${parsed.request.requestId}.result.json`), JSON.stringify({ ok: true }));
    expect((await run.done()).code).toBe(0);
  }
  expect(seen.map((r) => r.model)).toEqual(["haiku", "sonnet", "opus", "haiku"]);
  const bad = await runCli(["spawn", "--provider", "claude", "--task", "Hello", "--model", "x;y", "--no-start-app"], { XDG_DATA_HOME: dataHome }).done();
  expect(bad.code).not.toBe(0);
  expect(bad.stderr).toContain("--model must be");
  rmSync(dataHome, { recursive: true, force: true });
});

test("a handover takes over the parent's own spot, and older sessions are capped at three", () => {
  const parsed = parseChildRequest(JSON.stringify({ ...good, replace: true }), now);
  if (!parsed.ok) throw new Error("fixture");
  const plan = planChildLaunch({ request: parsed.request, tabs: [parentTab], nodes: [parentNode], size });
  if (!plan.ok) throw new Error(plan.reason);
  expect(plan.replaces).toBe(true);
  expect(plan.placement).toEqual({ x: parentNode.x, y: parentNode.y });
  // replace without a parent is ignored (a top-level spawn has nothing to take over)
  const { parentPaneId: _drop, ...orphan } = good as Record<string, unknown>;
  const top = parseChildRequest(JSON.stringify({ ...orphan, replace: true }), now);
  expect(top.ok && top.request.replace).toBeFalsy();
  let kept: Array<{ endedAt: number }> | undefined;
  let droppedTotal = 0;
  for (let i = 1; i <= 5; i += 1) {
    const merged = mergeEarlierSessions(kept, { endedAt: i });
    kept = merged.kept;
    droppedTotal += merged.dropped.length;
  }
  expect(kept?.map((session) => session.endedAt)).toEqual([5, 4, 3]);
  expect(droppedTotal).toBe(2);
});
