import { expect, test } from "@playwright/test";
import { cleanText, summaryFromSidecar } from "../src/lib/agentStatusSidecar";

// S2.89 — a helper's recorded task must reach the card header instead of "not captured".
const userTask =
  "Goal: תחזית הכנסות Full instructions: Read /home/u/.local/share/terminal-workspace/child-tasks/termfleet-helper-v1-dd0cf92b.md and carry out the instructions in it.";
const now = "Steps פתח במחשב את [התחזית המלאה](http://127.0.0.1:6578/forecast/) והשווה בין שני התרחישים";

test("helper preamble reads as its goal", () => {
  expect(cleanText(userTask)).toBe("תחזית הכנסות");
});

test("a narration line loses its link markup and section label", () => {
  expect(cleanText(now)).toBe("פתח במחשב את התחזית המלאה והשווה בין שני התרחישים");
});

test("the summary built from the real Income-Zen record carries the task and the step", () => {
  const summary = summaryFromSidecar(
    { source: "codex-narration", turn: "idle", updatedAt: Date.now(), userTask, now, todos: [] } as never,
    { status: "idle", task: "", now: "" } as never,
  );
  expect(`${summary.userTask ?? ""}${summary.task ?? ""}${summary.mainTask ?? ""}`).toContain("תחזית הכנסות");
  expect(summary.now).not.toMatch(/\]\(|^Steps/);
});
