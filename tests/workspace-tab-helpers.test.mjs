import test from "node:test";
import assert from "node:assert/strict";
import {
  restoreTargetForTab,
  startupCommandForAgent,
} from "../src/stores/workspaceTabHelpers.ts";

test("restoreTargetForTab prefers initialCwd then falls back to liveCwds", () => {
  assert.deepEqual(
    restoreTargetForTab({
      initialCwd: "  /srv/app  ",
      title: "App",
      restoreName: "codex",
      terminals: [],
    }),
    { cwd: "/srv/app", title: "App", providerName: "codex" },
  );
  assert.deepEqual(
    restoreTargetForTab(
      { initialCwd: "", title: "Shell", terminals: [{ id: "t1" }] },
      { t1: "/srv/live" },
    ),
    { cwd: "/srv/live", title: "Shell", providerName: undefined },
  );
  assert.equal(restoreTargetForTab({ initialCwd: "", terminals: [] }), null);
});

test("startupCommandForAgent formats terminal vs headless commands per provider", () => {
  const q = (s) => `'${s}'`;
  assert.equal(startupCommandForAgent("codex", "codex", "terminal", "hi", q), "codex");
  assert.equal(
    startupCommandForAgent("codex", "codex", "headless", "fix bug", q),
    "codex exec --json 'fix bug'",
  );
  assert.equal(
    startupCommandForAgent("claude", "claude", "headless", "fix bug", q),
    "claude -p --output-format=stream-json 'fix bug'",
  );
  assert.equal(startupCommandForAgent("codex", undefined, "headless", "hi", q), undefined);
});
