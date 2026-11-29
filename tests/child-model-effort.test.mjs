import assert from "node:assert/strict";
import test from "node:test";
import {
  childStartupCommand,
  managedChildLaunch,
  parseChildRequest,
} from "../src/lib/childTerminals.ts";

const NOW = 1_700_000_000_000;

function makeRequest(extra) {
  return JSON.stringify({
    version: 1,
    requestId: "req-model-effort-01",
    provider: "codex",
    task: "Run targeted unit tests",
    cwd: "/tmp/project",
    createdAt: NOW - 1000,
    ...extra,
  });
}

test("parseChildRequest accepts model and effort for both Codex and Claude", () => {
  const codex = parseChildRequest(
    makeRequest({ provider: "codex", model: "gpt-6.2-sol", effort: "medium" }),
    NOW,
  );
  assert.equal(codex.ok, true);
  if (codex.ok) {
    assert.equal(codex.request.model, "gpt-6.2-sol");
    assert.equal(codex.request.effort, "medium");
  }

  const claude = parseChildRequest(
    makeRequest({ provider: "claude", model: "sonnet", effort: "high" }),
    NOW,
  );
  assert.equal(claude.ok, true);
  if (claude.ok) {
    assert.equal(claude.request.model, "sonnet");
    assert.equal(claude.request.effort, "high");
  }
});

test("parseChildRequest refuses cross-provider models, bad efforts, and shell/opencode overrides", () => {
  assert.deepEqual(
    parseChildRequest(makeRequest({ provider: "codex", model: "sonnet" }), NOW),
    { ok: false, reason: "bad-model" },
  );
  assert.deepEqual(
    parseChildRequest(makeRequest({ provider: "claude", model: "gpt-6.2-sol" }), NOW),
    { ok: false, reason: "bad-model" },
  );
  assert.deepEqual(
    parseChildRequest(makeRequest({ provider: "claude", model: "made-up-model" }), NOW),
    { ok: false, reason: "bad-model" },
  );
  assert.deepEqual(
    parseChildRequest(makeRequest({ provider: "codex", effort: "turbo" }), NOW),
    { ok: false, reason: "bad-effort" },
  );
  assert.deepEqual(
    parseChildRequest(makeRequest({ provider: "claude", effort: "ultra" }), NOW),
    { ok: false, reason: "bad-effort" },
  );
  assert.deepEqual(
    parseChildRequest(makeRequest({ provider: "shell", model: "gpt-6.2-sol" }), NOW),
    { ok: false, reason: "bad-model" },
  );
  assert.deepEqual(
    parseChildRequest(makeRequest({ provider: "opencode", effort: "low" }), NOW),
    { ok: false, reason: "bad-effort" },
  );
});

test("managedChildLaunch and childStartupCommand pass model and effort cleanly", () => {
  assert.deepEqual(
    managedChildLaunch("codex", "Check build", "gpt-6.2-sol", "medium"),
    {
      version: 1,
      provider: "codex",
      task: "Check build",
      model: "gpt-6.2-sol",
      effort: "medium",
    },
  );
  assert.equal(
    childStartupCommand("codex", "Check build", undefined, "gpt-6.2-sol", "medium"),
    "codex -m 'gpt-6.2-sol' -c 'model_reasoning_effort=medium' 'Check build'; exec \"${SHELL:-bash}\" -l",
  );
  assert.equal(
    childStartupCommand("claude", "Check build", undefined, "haiku", "low"),
    "claude --model 'haiku' --permission-mode acceptEdits --effort 'low' 'Check build'; exec \"${SHELL:-bash}\" -l",
  );
});
