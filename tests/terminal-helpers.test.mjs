import test from "node:test";
import assert from "node:assert/strict";
import {
  validPreviewPort,
  detectLocalhostPreviewUrl,
  taskRunIdForActivity,
  phaseForStatus,
  summaryForWorkstreamStatus,
  activityKindForStatus,
  workstreamStatusForTerminalStatus,
  isTerminalStateDowngrade,
  shouldPreserveWorkstreamOnReady,
  readableOutputExcerpt,
  readableSnapshotExcerpt,
  SNAPSHOT_EXCERPT_THROTTLE_MS,
  isWorkstreamStatus,
  isWorkstreamPhase,
  isWorkstreamReadiness,
} from "../src/components/terminalPureHelpers.ts";

test("validPreviewPort accepts standard ports and rejects invalid ports", () => {
  assert.equal(validPreviewPort("80"), true);
  assert.equal(validPreviewPort("3000"), true);
  assert.equal(validPreviewPort("65535"), true);
  assert.equal(validPreviewPort("79"), false);
  assert.equal(validPreviewPort("65536"), false);
  assert.equal(validPreviewPort("abc"), false);
});

test("detectLocalhostPreviewUrl normalizes 0.0.0.0 and strips trailing slash", () => {
  assert.equal(
    detectLocalhostPreviewUrl("Server running at http://0.0.0.0:5173/"),
    "http://127.0.0.1:5173",
  );
  assert.equal(
    detectLocalhostPreviewUrl("Listening on localhost:8080"),
    "http://127.0.0.1:8080",
  );
  assert.equal(detectLocalhostPreviewUrl("no url here"), null);
});

test("taskRunIdForActivity returns timestamped command or fallback", () => {
  assert.equal(
    taskRunIdForActivity(
      { command: "npm test", startedAt: 100, updatedAt: 200 },
      "fallback-id",
    ),
    "100:npm test",
  );
  assert.equal(taskRunIdForActivity(undefined, "fallback-id"), "fallback-id");
});

test("phaseForStatus, activityKindForStatus, and workstreamStatusForTerminalStatus map cleanly", () => {
  assert.equal(phaseForStatus("waiting"), "needs-input");
  assert.equal(phaseForStatus("done"), "complete");
  assert.equal(phaseForStatus("failed"), "blocked");
  assert.equal(activityKindForStatus("done"), "complete");
  assert.equal(activityKindForStatus("ready"), "starting");
  assert.equal(workstreamStatusForTerminalStatus("exited"), "stopped");
  assert.equal(workstreamStatusForTerminalStatus("starting"), "ready");
  assert.equal(
    summaryForWorkstreamStatus("waiting").nextAction,
    "Send a follow-up prompt",
  );
});

test("isTerminalStateDowngrade prevents unstructured overwrite of final structured phase", () => {
  assert.equal(
    isTerminalStateDowngrade(
      { status: "running" },
      { phase: "complete", structuredStatus: true },
    ),
    true,
  );
  assert.equal(
    isTerminalStateDowngrade(
      { status: "running", structuredStatus: true },
      { phase: "complete", structuredStatus: true },
    ),
    false,
  );
  assert.equal(
    shouldPreserveWorkstreamOnReady({ phase: "complete" }),
    true,
  );
  assert.equal(
    shouldPreserveWorkstreamOnReady({ phase: "active", status: "running" }),
    false,
  );
});

test("workstream type guards validate known literals only", () => {
  assert.equal(isWorkstreamStatus("running"), true);
  assert.equal(isWorkstreamStatus("bogus"), false);
  assert.equal(isWorkstreamPhase("active"), true);
  assert.equal(isWorkstreamPhase("bogus"), false);
  assert.equal(isWorkstreamReadiness("provider-ready"), true);
  assert.equal(isWorkstreamReadiness("bogus"), false);
});

test("readableOutputExcerpt strips ANSI and structured blocks", () => {
  const raw =
    '\x1b[32mBuild ok\x1b[0m\n[[TERMFLEET_AGENT_EVENT {"status":"done"}]]\nuser@host$\nDone!';
  assert.equal(readableOutputExcerpt(raw), "Build ok\nDone!");
});

test("readableSnapshotExcerpt collapses rows and ignores null cells", () => {
  const snapshot = {
    cells: [
      [{ c: "H" }, { c: "i" }, { c: "\u0000" }, { c: "!" }],
      [{ c: " " }, { c: " " }],
    ],
  };
  assert.equal(readableSnapshotExcerpt(snapshot), "Hi !");
  assert.equal(SNAPSHOT_EXCERPT_THROTTLE_MS, 500);
});
