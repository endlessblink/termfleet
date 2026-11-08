import { expect, test } from "@playwright/test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { childStartupCommand } from "../src/lib/childTerminals";
import * as cli from "../scripts/termfleet-child.mjs";

// S2.41: the app process (not the window) takes simple helper-start requests, starts the
// session once and records it; the window only attaches the card. These checks read the
// sources so the wiring cannot be dropped, and pin the pieces shared across the two sides.
// A missing file reads as empty, so on the old code these fail by assertion, not by a crash.
const read = (path: string) => {
  try {
    return readFileSync(join(process.cwd(), path), "utf8");
  } catch {
    return "";
  }
};

test("the backend intake module exists and is started from the app process", () => {
  const intake = read("src-tauri/src/child_intake.rs");
  expect(intake).toContain("pub fn backend_handles");
  expect(intake).toContain("write_record(dir, id, &record)"); // record BEFORE the start
  expect(intake).toContain("start-unverified"); // a crash is reconciled, never repeated
  const lib = read("src-tauri/src/lib.rs");
  expect(lib).toContain("mod child_intake;");
  expect(lib).toContain("child_intake::start();");
  expect(lib).toContain("commands::child_intake_list");
  expect(lib).toContain("commands::child_intake_mark");
});

test("the window leaves backend requests alone and attaches cards from the records", () => {
  expect(read("src-tauri/src/commands.rs")).toContain("crate::child_intake::backend_handles(&text, now_ms)");
  const loop = read("src/lib/childRequestLoop.ts");
  expect(loop).toContain('"child_intake_list"');
  expect(loop).toContain('"child_intake_mark"');
  expect(loop).toContain("id: record.childTabId");
});

test("the shell start command is the same string on both sides", () => {
  // Golden string, mirrored in child_intake.rs (shell_command_matches_the_window_builder).
  expect(childStartupCommand("shell", "echo hi")).toBe('echo hi; exec "${SHELL:-bash}" -l');
});

test("the CLI accepts a fresh backend heartbeat only for requests the backend can start", () => {
  // Namespace import: on the old code the names are missing, which must fail by assertion, not by a link error.
  const { backendCanStart, intakeHeartbeatAgeMs } = cli as unknown as {
    backendCanStart: (r: object) => boolean;
    intakeHeartbeatAgeMs: (dir: string) => number;
  };
  expect(typeof backendCanStart).toBe("function");
  expect(typeof intakeHeartbeatAgeMs).toBe("function");
  expect(read("scripts/termfleet-child.mjs")).toContain("backendOk && intakeHeartbeatAgeMs(dir) < LISTENER_FRESH_MS");
  const plain = { handover: false, projectId: undefined, near: undefined, replace: undefined, cwd: "/tmp" };
  expect(backendCanStart(plain)).toBe(true);
  expect(backendCanStart({ ...plain, handover: true })).toBe(false);
  expect(backendCanStart({ ...plain, projectId: "p1" })).toBe(false);
  expect(backendCanStart({ ...plain, near: "/tmp" })).toBe(false);
  expect(backendCanStart({ ...plain, replace: true })).toBe(false);
  expect(backendCanStart({ ...plain, cwd: "rel" })).toBe(false);
  const dir = mkdtempSync(join(tmpdir(), "tf-heartbeat-"));
  try {
    expect(intakeHeartbeatAgeMs(dir)).toBe(Infinity);
    writeFileSync(join(dir, ".intake-heartbeat"), JSON.stringify({ updatedAt: Date.now() - 500, pid: 1 }));
    expect(intakeHeartbeatAgeMs(dir)).toBeLessThan(5_000);
    writeFileSync(join(dir, ".intake-heartbeat"), JSON.stringify({ updatedAt: Date.now() - 60_000, pid: 1 }));
    expect(intakeHeartbeatAgeMs(dir)).toBeGreaterThan(30_000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
