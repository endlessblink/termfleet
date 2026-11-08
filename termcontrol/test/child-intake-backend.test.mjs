import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// S2.41: the app process (not the window) takes simple helper-start requests, starts the
// session once and records it; the window only attaches the card. These checks read the
// sources so the wiring cannot be dropped, and pin the pieces shared across the two sides.
// A missing file reads as empty, so on the old code these fail by assertion, not by a crash.
const root = new URL("../../", import.meta.url).pathname;
const read = (path) => {
  try {
    return readFileSync(join(root, path), "utf8");
  } catch {
    return "";
  }
};
const has = (text, needle, label) => assert.ok(text.includes(needle), label ?? `missing: ${needle}`);

test("the backend intake module exists and is started from the app process", () => {
  const intake = read("src-tauri/src/child_intake.rs");
  has(intake, "pub fn backend_handles");
  has(intake, "write_record(dir, id, &record)", "the record is written BEFORE the start");
  has(intake, "start-unverified", "a crash is reconciled, never repeated");
  const lib = read("src-tauri/src/lib.rs");
  has(lib, "mod child_intake;");
  has(lib, "child_intake::start();");
  has(lib, "commands::child_intake_list");
  has(lib, "commands::child_intake_mark");
});

test("the window leaves backend requests alone and attaches cards from the records", () => {
  has(read("src-tauri/src/commands.rs"), "crate::child_intake::backend_handles(&text, now_ms)");
  const loop = read("src/lib/childRequestLoop.ts");
  has(loop, '"child_intake_list"');
  has(loop, '"child_intake_mark"');
  has(loop, "id: record.childTabId");
});

test("the shell start command is the same string on both sides", () => {
  // Golden string, mirrored in child_intake.rs (shell_command_matches_the_window_builder).
  has(read("src/lib/childTerminals.ts"), 'return `${bound}; exec "\\${SHELL:-bash}" -l`;');
  has(read("src-tauri/src/child_intake.rs"), 'assert_eq!(shell_startup_command("echo hi"), "echo hi; exec \\"${SHELL:-bash}\\" -l");');
});

test("the CLI accepts a fresh backend heartbeat only for requests the backend can start", async () => {
  has(read("scripts/termfleet-child.mjs"), "backendOk && intakeHeartbeatAgeMs(dir) < LISTENER_FRESH_MS");
  const cli = await import(join(root, "scripts/termfleet-child.mjs"));
  assert.equal(typeof cli.backendCanStart, "function");
  assert.equal(typeof cli.intakeHeartbeatAgeMs, "function");
  const plain = { handover: false, projectId: undefined, near: undefined, replace: undefined, cwd: "/tmp" };
  assert.equal(cli.backendCanStart(plain), true);
  for (const change of [{ handover: true }, { projectId: "p1" }, { near: "/tmp" }, { replace: true }, { cwd: "rel" }]) {
    assert.equal(cli.backendCanStart({ ...plain, ...change }), false, JSON.stringify(change));
  }
  const dir = mkdtempSync(join(tmpdir(), "tf-heartbeat-"));
  try {
    assert.equal(cli.intakeHeartbeatAgeMs(dir), Infinity);
    writeFileSync(join(dir, ".intake-heartbeat"), JSON.stringify({ updatedAt: Date.now() - 500, pid: 1 }));
    assert.ok(cli.intakeHeartbeatAgeMs(dir) < 5_000);
    writeFileSync(join(dir, ".intake-heartbeat"), JSON.stringify({ updatedAt: Date.now() - 60_000, pid: 1 }));
    assert.ok(cli.intakeHeartbeatAgeMs(dir) > 30_000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
