import test from "node:test";
import assert from "node:assert/strict";
import {
  launchModeForAgent,
  appendWorkstreamEvent,
  createAgentWorkstreamRunId,
  recoveryReviewPriority,
} from "../src/stores/workspaceWorkstreamHelpers.ts";

test("launchModeForAgent formats headless vs terminal profiles", () => {
  assert.equal(launchModeForAgent("Codex", "CLI", "headless"), "Codex headless status stream");
  assert.equal(launchModeForAgent("Codex", "CLI", "terminal"), "CLI");
});

test("appendWorkstreamEvent caps history at 12 events", () => {
  let events = [];
  for (let i = 0; i < 15; i += 1) {
    events = appendWorkstreamEvent(events, { kind: "status", label: `e${i}` });
  }
  assert.equal(events.length, 12);
  assert.equal(events[0].label, "e3");
  assert.equal(events[11].label, "e14");
});

test("createAgentWorkstreamRunId embeds provider prefix and base36 timestamp", () => {
  const id = createAgentWorkstreamRunId("claude", 1700000000000);
  assert.match(id, /^claude-[a-z0-9]+-[a-f0-9]{6}$/);
});

test("recoveryReviewPriority orders recoverable > unknown > backup-only > intentional-kill", () => {
  assert.equal(recoveryReviewPriority({ lifecycle: "recoverable" }), 3);
  assert.equal(recoveryReviewPriority({ lifecycle: "unknown" }), 2);
  assert.equal(recoveryReviewPriority({ lifecycle: "backup-only" }), 1);
  assert.equal(recoveryReviewPriority({ lifecycle: "intentional-kill" }), 0);
});
