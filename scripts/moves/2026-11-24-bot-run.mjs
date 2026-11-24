#!/usr/bin/env node
// One verbatim move (manager's disclosed exception, 24 Nov 2026): the launch code leaves bots.mjs for bot-run.mjs.
//   node scripts/moves/2026-11-24-bot-run.mjs            move the lines
//   node scripts/moves/2026-11-24-bot-run.mjs --verify   prove the moved lines and the rest of bots.mjs against the base commit
// It only moves whole lines. The header and footer of bot-run.mjs and the import in bots.mjs are written by hand.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = 'e2f54a21';
const FROM = 'termcontrol/bridge/bots.mjs', TO = 'termcontrol/bridge/bot-run.mjs';
const MARK = '// >>> moved lines\n', END = '// <<< moved lines\n';
const RANGES = [[94, 94], [97, 101], [121, 122], [184, 300], [334, 744]]; // 1-based, inclusive, in the base file

const base = execFileSync('git', ['show', `${BASE}:${FROM}`], { maxBuffer: 64 * 1024 * 1024 });
const lines = base.toString('utf8').split('\n');
const inside = (n) => RANGES.some(([a, b]) => n >= a && n <= b);
const block = RANGES.map(([a, b]) => lines.slice(a - 1, b).join('\n') + '\n').join('');
const rest = lines.filter((_, i) => !inside(i + 1)).join('\n');
const sha = (s) => createHash('sha256').update(s).digest('hex');

const target = readFileSync(TO, 'utf8');
const at = target.indexOf(MARK), end = target.indexOf(END);
if (at < 0 || end < at) throw Error('bot-run.mjs has no place for the moved lines');
if (process.argv.includes('--verify')) {
  const moved = target.slice(at + MARK.length, end);
  console.log(`moved block  base ${sha(block)}  here ${sha(moved)}  ${moved === block ? 'IDENTICAL' : 'DIFFERENT'}  (${block.split('\n').length - 1} lines)`);
  // Everything else in bots.mjs: what stayed against what is there now. Only hand-made edits may show.
  const directory = mkdtempSync(join(tmpdir(), 'bot-run-move-'));
  try {
    writeFileSync(join(directory, 'stayed'), rest);
    const diff = spawnSync('git', ['diff', '--no-index', '--unified=0', '--no-color', join(directory, 'stayed'), FROM], { encoding: 'utf8' }).stdout.split('\n').filter(l => /^[+-](?![+-])/.test(l));
    console.log(`hand-made edits in the rest of bots.mjs: ${diff.length} changed line(s)`);
    for (const line of diff) console.log(`  ${line.slice(0, 150)}`);
  } finally { rmSync(directory, { recursive: true, force: true }); }
  process.exit(moved === block ? 0 : 1);
}
if (!readFileSync(FROM).equals(base)) throw Error('bots.mjs is not the base file; nothing moved');
if (target.slice(at + MARK.length, end)) throw Error('Lines were already moved');
writeFileSync(TO, target.slice(0, at + MARK.length) + block + target.slice(end));
writeFileSync(FROM, rest);
console.log(`moved ${block.split('\n').length - 1} lines, sha256 ${sha(block)}`);
