#!/usr/bin/env node
// node scripts/archive-proven.mjs <id> --proof <path-or-link>     archive a proven carried item, then re-render the plan
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { archiveItem } from './lib/proven-items.mjs';
const file = new URL('../docs/plan-review/carried.json', import.meta.url).pathname;
const id = process.argv[2]; const proof = process.argv[process.argv.indexOf('--proof') + 1];
const carried = JSON.parse(fs.readFileSync(file, 'utf8'));
try { archiveItem(carried, id, proof); } catch (e) { console.error(e.message); process.exit(2); }
fs.writeFileSync(file, JSON.stringify(carried, null, 2));
execFileSync(process.execPath, [new URL('./plan-door.mjs', import.meta.url).pathname, 'render'], { stdio: 'inherit' });
console.log(`${id} archived with proof ${proof}`);
