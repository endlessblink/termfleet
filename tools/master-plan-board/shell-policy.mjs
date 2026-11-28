// Small, bounded shell inspection, not a shell interpreter. Unknown programs remain
// outside this guard's coverage; errors still use the caller's fail-open contract.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export function realTarget(file) {
  let parent = path.resolve(file), tail = [];
  while (!fs.existsSync(parent)) {
    const next = path.dirname(parent);
    if (next === parent) break;
    tail.unshift(path.basename(parent)); parent = next;
  }
  return path.join(fs.realpathSync(parent), ...tail);
}
export const contains = (root, file) => file === root || file.startsWith(`${root}${path.sep}`);

/** Split operators only outside quotes; preserve escaped and quoted words. */
export function shellCommands(text, depth = 0) {
  if (depth > 4) throw Error('shell wrappers exceed inspection depth');
  const commands = []; let words = [], word = '', quote = null, active = false;
  const flushWord = () => { if (active) words.push(word); word = ''; active = false; };
  const flush = () => { flushWord(); if (words.length) commands.push(words); words = []; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && quote !== "'" && i + 1 < text.length) { word += text[++i]; active = true; continue; }
    if (quote) { if (ch === quote) quote = null; else word += ch; continue; }
    if (ch === '"' || ch === "'") { quote = ch; active = true; continue; }
    if (';|&\n'.includes(ch)) { flush(); continue; }
    if (/\s/.test(ch)) { flushWord(); continue; }
    if (ch === '>') {
      flushWord(); let op = '>'; if (text[i + 1] === '>') { op += '>'; i++; }
      words.push(`\0${op}`); continue;
    }
    word += ch; active = true;
  }
  if (quote) throw Error('unfinished shell quote');
  flush();
  return commands.flatMap((original) => {
    let w = original.slice();
    while (/^[A-Za-z_][A-Za-z_0-9]*=/.test(w[0] || '')) w.shift();
    while (['env', 'command', 'exec', 'rtk'].includes(path.basename(w[0] || ''))) {
      const wrapper = path.basename(w.shift());
      if (wrapper === 'rtk' && w[0] === 'proxy') w.shift();
      while (w.length && (w[0].startsWith('-') || /^[A-Za-z_][A-Za-z_0-9]*=/.test(w[0]))) {
        const arg = w.shift();
        if (wrapper === 'env' && ['-u', '--unset'].includes(arg)) w.shift();
        if (wrapper === 'env' && ['-C', '--chdir', '-S', '--split-string'].includes(arg)) throw Error('env directory/string wrapper needs a shell-specific check');
      }
    }
    if (path.basename(w[0] || '') === 'lean-ctx' && w[1] === '-c' && w[2]) return shellCommands(w.slice(2).join(' '), depth + 1);
    if (/^(ba|z|da)?sh$/.test(path.basename(w[0] || '')) && /^-[a-z]*c$/.test(w[1] || '') && w[2]) return shellCommands(w[2], depth + 1);
    const redirects = [];
    w = w.map((value, i) => { if (value.startsWith('\0')) { redirects.push(i); return value.slice(1); } return value; });
    w.redirects = redirects;
    return w.length ? [w] : [];
  });
}

const options = (args) => args.slice(0, args.includes('--') ? args.indexOf('--') : args.length);
const flag = (args, short, long) => options(args).some((a) => a === long || (short && /^-[^-]/.test(a) && a.slice(1).includes(short)));
export const gitDryRun = (sub, args) => ['clean', 'push'].includes(sub) && flag(args, 'n', '--dry-run');
export function destructiveGit(sub, args) {
  if (sub === 'reset' && options(args).some((a) => a === '--hard' || a.startsWith('--hard='))) return 'git reset --hard discards work';
  if (sub === 'clean' && flag(args, 'f', '--force') && !flag(args, 'n', '--dry-run')) return 'git clean --force discards uncommitted files';
  if (sub === 'push' && !flag(args, 'n', '--dry-run') && (flag(args, 'f', '--force') || args.some((a) => /^--force-(with-lease|if-includes)(=|$)/.test(a) || a.startsWith('+')))) return 'force-push replaces remote history';
  return null;
}

/** Only paths the program changes, not source files it reads. */
export function writeTargets(w) {
  const name = path.basename(w[0]);
  const args = w.slice(1), plain = args.filter((a) => !a.startsWith('-'));
  if (['cp', 'install', 'ln'].includes(name)) {
    const target = args.findIndex((a) => a === '-t' || a === '--target-directory');
    const inline = args.find((a) => a.startsWith('--target-directory='));
    const attached = args.find((a) => /^-t.+/.test(a));
    return inline ? [inline.slice(inline.indexOf('=') + 1)] : attached ? [attached.slice(2)] : target >= 0 ? [args[target + 1]].filter(Boolean) : plain.slice(-1);
  }
  if (name === 'mv') return plain;
  if (name === 'sed') return flag(args, 'i', '--in-place') || args.some((a) => a.startsWith('--in-place=')) ? plain.slice(1) : [];
  if (name === 'dd') return args.filter((a) => a.startsWith('of=')).map((a) => a.slice(3));
  if (['rm', 'touch', 'truncate', 'tee', 'mkdir', 'rmdir', 'chmod'].includes(name)) return plain;
  return [];
}

export function removesTracked(w, dir, actingWorktree, worktreeOf) {
  if (path.basename(w[0]) !== 'rm' || !flag(w.slice(1), 'r', '--recursive') && !flag(w.slice(1), 'R', '--recursive') || !flag(w.slice(1), 'f', '--force')) return false;
  for (const arg of writeTargets(w)) {
    const target = realTarget(path.resolve(dir, arg));
    if (actingWorktree && contains(target, actingWorktree)) return true;
    const wt = worktreeOf(target);
    if (!wt) continue;
    const r = spawnSync('git', ['-C', wt, 'ls-files', '-z', '--', target], { encoding: 'utf8', timeout: 500, maxBuffer: 1024 * 1024 });
    if (r.error || r.status !== 0) throw Error('could not inspect tracked removal targets');
    if (r.stdout) return true;
  }
  return false;
}
