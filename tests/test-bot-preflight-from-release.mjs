import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("a copy of the preflight running from a release folder still finds the fleet checker", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "release-copy-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // the same place the real copies live: <cache>/termfleet/releases/<release>/scripts/lib
  const lib = join(root, ".cache/termfleet/releases/unify-abc/scripts/lib");
  mkdirSync(lib, { recursive: true });
  cpSync(join(repository, "scripts/lib/bot-workflow-preflight.mjs"), join(lib, "bot-workflow-preflight.mjs"));
  const { fleetCheckerCandidates } = await import(join(lib, "bot-workflow-preflight.mjs"));
  const found = fleetCheckerCandidates({ HOME: root }).filter((p) => require_exists(p));
  assert.ok(found.length >= 1, `none of ${JSON.stringify(fleetCheckerCandidates({ HOME: root }))} exists`);
});

import { existsSync } from "node:fs";
const require_exists = (p) => existsSync(p);
