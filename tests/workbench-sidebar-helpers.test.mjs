import test from "node:test";
import assert from "node:assert/strict";
import {
  workstreamLabel,
  recoverySessionLabel,
  workstreamScanStatus,
  workstreamAttentionText,
  countLabel,
  terminalForTab,
  boundTaskLineup,
  localServiceStatusText,
  localServiceHostText,
} from "../src/components/workbenchSidebarHelpers.ts";

test("workstreamLabel maps known providers and defaults to Codex", () => {
  assert.equal(workstreamLabel("claude"), "Claude");
  assert.equal(workstreamLabel("opencode"), "OpenCode");
  assert.equal(workstreamLabel("shell"), "Shell");
  assert.equal(workstreamLabel(undefined), "Codex");
});

test("recoverySessionLabel describes all lifecycle states honestly", () => {
  assert.match(recoverySessionLabel({ lifecycle: "intentional-kill" }), /closed by you/i);
  assert.match(recoverySessionLabel({ lifecycle: "recoverable" }), /recoverable/i);
  assert.match(recoverySessionLabel({ lifecycle: "backup-only" }), /backup/i);
  assert.match(recoverySessionLabel({ lifecycle: "unknown" }), /needs review/i);
});

test("workstreamScanStatus and workstreamAttentionText prioritize blocked/waiting/done accurately", () => {
  assert.equal(workstreamScanStatus({ status: "done" }), "done");
  assert.equal(workstreamScanStatus({ readiness: "auth-required" }), "blocked");
  assert.equal(workstreamScanStatus({ activityKind: "waiting" }), "waiting");
  assert.equal(workstreamScanStatus({ status: "running" }), "working");
  assert.equal(workstreamScanStatus({ status: "stopped" }), "idle");

  assert.equal(workstreamAttentionText({ readiness: "auth-required" }), "needs auth");
  assert.equal(workstreamAttentionText({ phase: "blocked" }), "recovery");
  assert.equal(workstreamAttentionText({ risk: "high" }), "risk");
  assert.equal(workstreamAttentionText({ status: "done" }), "review ready");
  assert.equal(workstreamAttentionText({}), "watch");
});

test("countLabel trims, counts, and sorts descending then alphabetically", () => {
  assert.deepEqual(countLabel([" b ", "a", "", "b", "c", "a"]), [
    { label: "a", count: 2 },
    { label: "b", count: 2 },
    { label: "c", count: 1 },
  ]);
});

test("terminalForTab picks activePaneId first and falls back to first terminal", () => {
  const t1 = { id: "1", paneId: "p1" };
  const t2 = { id: "2", paneId: "p2" };
  assert.equal(terminalForTab({ activePaneId: "p2", terminals: [t1, t2] }), t2);
  assert.equal(terminalForTab({ activePaneId: "missing", terminals: [t1, t2] }), t1);
});

test("boundTaskLineup and localService helpers handle valid and edge inputs", () => {
  assert.equal(boundTaskLineup(undefined), undefined);
  assert.deepEqual(
    boundTaskLineup({ id: "TF-1", title: "Fix map", status: "done", rawStatus: "Done" })?.[0]?.status,
    "completed",
  );
  assert.equal(localServiceStatusText({ status: "live" }), "live");
  assert.equal(localServiceStatusText({ status: "other" }), "unknown");
  assert.equal(localServiceHostText({ url: "http://127.0.0.1:5177/app" }), "127.0.0.1");
  assert.equal(localServiceHostText({ url: "localhost:8810" }), "localhost");
});
