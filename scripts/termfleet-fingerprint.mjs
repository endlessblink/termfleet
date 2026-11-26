#!/usr/bin/env node
// The read-back after a switch: compares the saved terminals now with the fingerprint taken before the switch (the newest one, or the
// file named). Prints what is unchanged, grown, rewritten, expired by the retention rule, or lost; exits 1 if any was lost.
import fs from "node:fs";
import path from "node:path";
import { compareFingerprint, fingerprintsDir, takeFingerprint } from "./lib/terminal-fingerprint.mjs";

const [command = "compare", named] = process.argv.slice(2);
if (command === "take") { const t = takeFingerprint({ reason: "by hand" }); console.log(`${t.count} saved terminals: ${t.file}`); process.exit(0); }
if (command !== "compare") { console.error("Usage: termfleet-fingerprint.mjs take | compare [fingerprint file]"); process.exit(64); }
const dir = fingerprintsDir();
const file = named || (fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort().map((n) => path.join(dir, n)).at(-1) : null);
if (!file) { console.error("No fingerprint was taken before the switch; nothing can be proven."); process.exit(2); }
const before = JSON.parse(fs.readFileSync(file, "utf8")), r = compareFingerprint(before);
console.log(`Fingerprint ${before.at} (${file}): ${r.before} saved terminals then, ${r.after} now.`);
console.log(`unchanged ${r.unchanged.length}, grown ${r.appended.length}, rewritten ${r.rewritten.length}, expired by the ${30}-day rule ${r.expired.length}, lost ${r.lost.length}`);
for (const id of r.rewritten) console.log(`  rewritten: ${id}`);
for (const id of r.lost) console.log(`  LOST: ${id}`);
process.exit(r.intact ? 0 : 1);
