import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CHECKER = "tools/check_bot_workflow.py";

// A copy of the preflight in a release folder (not a git checkout, nowhere near the bots directory), as termfleet-child
// really runs it: <cache>/termfleet/releases/<release>/scripts/lib. It must find the fleet checker through the saved
// fleet location (~/.config/termfleet/fleet.json) or TERMFLEET_BOTS_DIRECTORY, never through one person's machine path
// baked into the source (verify:no-machine-paths, 14.12.2026).
async function releaseCopy(t) {
  const root = mkdtempSync(join(tmpdir(), "release-copy-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // termfleet-child runs from wherever it is started; the lookup also tries folders next to the working folder, so the
  // test starts inside the release copy's own root (never next to a real bots directory, whichever checkout runs it).
  const before = process.cwd();
  process.chdir(root);
  t.after(() => process.chdir(before));
  const lib = join(root, ".cache/termfleet/releases/unify-abc/scripts/lib");
  mkdirSync(lib, { recursive: true });
  for (const f of ["bot-workflow-preflight.mjs", "main-repo.mjs"]) cpSync(join(repository, "scripts/lib", f), join(lib, f));
  const bots = join(root, "somewhere/bots-directory");
  mkdirSync(join(bots, "tools"), { recursive: true });
  writeFileSync(join(bots, CHECKER), "# checker\n");
  const { fleetCheckerCandidates } = await import(join(lib, "bot-workflow-preflight.mjs"));
  return { root, bots, fleetCheckerCandidates };
}

test("a copy of the preflight running from a release folder finds the checker at the saved fleet location", async (t) => {
  const { root, bots, fleetCheckerCandidates } = await releaseCopy(t);
  mkdirSync(join(root, ".config/termfleet"), { recursive: true });
  writeFileSync(join(root, ".config/termfleet/fleet.json"), JSON.stringify({ botsDirectory: bots }));
  const found = fleetCheckerCandidates({ HOME: root }).filter((p) => existsSync(p));
  assert.deepEqual(found, [join(bots, CHECKER)]);
});

test("a copy of the preflight running from a release folder finds the checker named by TERMFLEET_BOTS_DIRECTORY", async (t) => {
  const { root, bots, fleetCheckerCandidates } = await releaseCopy(t);
  const candidates = fleetCheckerCandidates({ HOME: root, TERMFLEET_BOTS_DIRECTORY: bots });
  assert.equal(candidates[0], join(bots, CHECKER));
});
