#!/usr/bin/env node
// node scripts/live-status.mjs [file ...]   (no files: everything uncommitted, plus files committed in the last 6 hours)
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { decideLive, liveFacts, gitFor, SHIPPED } from './lib/live-status.mjs';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
let files = process.argv.slice(2);
if (!files.length) files = [...git(['status', '--porcelain']).split('\n').filter(Boolean).map((l) => l.slice(3).trim()), ...git(['log', '--since=6 hours ago', '--name-only', '--format=']).split('\n').filter(Boolean)].filter((f) => SHIPPED.test(f));
const facts = liveFacts();
const result = decideLive({ files, facts, git: gitFor(repo) });
console.log(`installed release: ${facts.live?.slice(0, 10) || 'unknown'}; bridge restarted on it: ${facts.bridgeLoaded ? 'yes' : 'no'}`);
for (const r of result.rows) console.log(`${r.state.padEnd(32)} ${r.file}`);
console.log(result.line || 'No shipped code files in this set.');
