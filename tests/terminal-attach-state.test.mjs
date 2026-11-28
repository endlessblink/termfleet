import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyAttachFailureStage,
  presentTerminalAttachFailure,
} from "../src/lib/terminalAttachState.ts";

test("live daemon session with attach failure is never declared not running (TF-181)", () => {
  const view = presentTerminalAttachFailure({
    stage: "attach-failed",
    detail: "grid_attach timed out",
    sessionLiveInDaemon: true,
  });
  assert.equal(view.declaresStopped, false);
  assert.equal(view.canRetry, true);
  assert.match(view.title, /running.*display disconnected/i);
  assert.equal(view.stageLabel, "screen attachment failed");
});

test("snapshot and diff feed failures distinguish display disconnect from stopped process", () => {
  const snap = presentTerminalAttachFailure({
    stage: "snapshot-failed",
    detail: "snapshot rpc error",
    sessionLiveInDaemon: false,
  });
  assert.equal(snap.declaresStopped, false);
  assert.equal(snap.stageLabel, "screen refresh failed");
  assert.match(snap.title, /display disconnected/i);

  const diff = presentTerminalAttachFailure({
    stage: "diff-failed",
    detail: "Terminal grid diff failed: bad payload",
    sessionLiveInDaemon: false,
  });
  assert.equal(diff.declaresStopped, false);
  assert.equal(diff.stageLabel, "screen update failed");
});

test("transient busy retry shows connecting state without retry button or stopped claim", () => {
  const busy = presentTerminalAttachFailure({
    stage: "attach-busy",
    detail: "Terminal attach is busy; retrying in 250ms.",
    sessionLiveInDaemon: true,
  });
  assert.equal(busy.declaresStopped, false);
  assert.equal(busy.canRetry, false);
  assert.match(busy.title, /connecting/i);
});

test("daemon unreachable error is classified distinctly from a stopped terminal", () => {
  const stage = classifyAttachFailureStage(
    "daemon socket is not reachable (ENOENT)",
    "attach-failed",
  );
  assert.equal(stage, "daemon-unreachable");
  const view = presentTerminalAttachFailure({
    stage,
    detail: "daemon socket is not reachable (ENOENT)",
    sessionLiveInDaemon: false,
  });
  assert.equal(view.declaresStopped, false);
  assert.match(view.title, /service is not responding/i);
});

test("genuinely non-live session with attach failure still reports not running", () => {
  const view = presentTerminalAttachFailure({
    stage: "attach-failed",
    detail: "unknown session id",
    sessionLiveInDaemon: false,
  });
  assert.equal(view.declaresStopped, true);
  assert.equal(view.canRetry, true);
  assert.equal(view.title, "This terminal is not running");
});
