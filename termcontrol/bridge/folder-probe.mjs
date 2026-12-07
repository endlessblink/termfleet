// S2.164 / TF-265 (7 Dec 2026): one drive that stopped answering froze every bot for 25 minutes, because the
// bridge looked at bots' folders (project folder, extra folders, files a bot links to, saved results) with
// blocking file calls on its only thread.
//
// Rule now: the bridge's thread never asks a bot's folder anything. A short-lived helper process
// (folder-probe-child.mjs) asks, with a time limit, and the answers are kept for a short while. Code on the
// bridge's thread only reads the kept answers. A drive whose helper did not answer in time is "not answering"
// for a while: nothing under it is asked again until then, and only the bots that use it are marked.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CHILD = fileURLToPath(new URL('./folder-probe-child.mjs', import.meta.url));

/** Mount points, longest first, from /proc (procfs never waits on a drive). */
function readMounts() {
  try {
    return fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n').filter(Boolean)
      .map((line) => line.split(' ')[4].replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8))))
      .sort((a, b) => b.length - a.length);
  } catch { return ['/']; }
}

/** The mount point a path sits on (by its written path). */
export function mountOf(p, mounts) {
  const full = path.resolve(String(p || '/'));
  return mounts.find((m) => m === '/' || full === m || full.startsWith(m + '/')) || '/';
}

/** A helper that could not even start in time: the computer is busy, which says nothing about the drive. */
export class SlowStart extends Error {}

/**
 * Runs one helper process for some questions. The time limit counts from the helper's "ready" line (it is up and
 * about to look), so only a folder that does not answer can use it up; a helper that cannot start within
 * `startMs` rejects with SlowStart instead.
 */
function runChild(ops, timeoutMs, startMs = 20000) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CHILD], { stdio: ['pipe', 'pipe', 'ignore'], cwd: '/' });
    let out = '', done = false, timer = null;
    const finish = (fn, value) => { if (!done) { done = true; clearTimeout(timer); fn(value); } };
    const kill = () => { try { child.kill('SIGKILL'); } catch {} };
    timer = setTimeout(() => { kill(); finish(reject, new SlowStart('the folder helper could not start in time')); }, startMs);
    child.stdout.on('data', (b) => {
      const before = out; out += b;
      if (!before.includes('\n') && out.includes('\n')) { clearTimeout(timer); timer = setTimeout(() => { kill(); finish(reject, new Error('folder did not answer in time')); }, timeoutMs); }
    });
    child.on('error', (e) => finish(reject, new SlowStart(String(e?.message || e))));
    child.on('close', () => { try { finish(resolve, JSON.parse(out.slice(out.indexOf('\n') + 1))); } catch (e) { finish(reject, new SlowStart(String(e?.message || e))); } });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(ops));
  });
}

const subjectOf = (op) => op.path || op.cwd || '/';
const keyOf = (op) => JSON.stringify([op.op, op.path || '', op.cwd || '', op.raw || '', op.query || '']);
// Answers that are used once and never kept: file contents, folder listings, searches, a new folder.
const once = (op) => !!op.bytes || op.op === 'list' || op.op === 'search' || op.op === 'mkdir' || op.op === 'walk';

export function createFolderProbe({ timeoutMs = 1500, startMs = 20000, freshMs = 15000, hungMs = 30000, gitKeepMs = 10 * 60_000, now = () => Date.now(), run = runChild, mounts = readMounts } = {}) {
  const kept = new Map();        // question -> { at, value } (value null = not there / not allowed)
  const hungUntil = new Map();   // mount point -> time until which it counts as not answering
  const asking = new Map();      // mount point -> the helper running for it now (one at a time per drive)
  let mountList = null, mountsAt = 0;
  const mountsNow = () => { if (!mountList || now() - mountsAt > 5000) { mountList = mounts(); mountsAt = now(); } return mountList; };
  const mountFor = (p) => mountOf(p, mountsNow());
  const isHung = (p) => { const until = hungUntil.get(mountFor(p)); return !!until && until > now(); };
  const keptValue = (op, life = freshMs) => { const e = kept.get(keyOf(op)); return e && now() - e.at < life ? e : undefined; };

  /** Asks the helper for whatever is not known yet; never waits longer than the time limit per drive. */
  async function ask(ops, { timeoutMs: limit = timeoutMs } = {}) {
    // The drive list is read fresh for every question round (procfs, never waits), so a drive mounted a moment ago
    // is its own group: a drive that hangs is never blamed on the drive it sits on.
    mountList = mounts(); mountsAt = now();
    const todo = new Map();
    for (const op of ops) {
      if (!op || (!once(op) && keptValue(op)) || isHung(subjectOf(op))) continue;
      const mount = mountFor(subjectOf(op));
      if (!todo.has(mount)) todo.set(mount, new Map());
      todo.get(mount).set(keyOf(op), op);
    }
    await Promise.all([...todo].map(async ([mount, group]) => {
      for (let i = 0; i < 3 && asking.has(mount); i++) await asking.get(mount).catch(() => {});
      if (isHung(mount)) return;
      const still = [...group.values()].filter((op) => once(op) || !keptValue(op));
      if (!still.length) return;
      // The time limits are kept here too, so no helper (or stand-in) can make a caller wait longer than them.
      // A helper that could not even start (a busy computer) leaves the answers unknown and marks nothing.
      let timer;
      const limited = Promise.race([run(still, limit, startMs), new Promise((_, no) => { timer = setTimeout(() => no(new Error('folder did not answer in time')), startMs + limit + 250); })]);
      const job = limited.finally(() => clearTimeout(timer)).then((answers) => {
        still.forEach((op, i) => { if (!once(op)) kept.set(keyOf(op), { at: now(), value: answers?.[i] ?? null }); else op.answer = answers?.[i] ?? null; });
        hungUntil.delete(mount);
      }, (error) => { if (!(error instanceof SlowStart)) hungUntil.set(mount, now() + hungMs); });
      asking.set(mount, job);
      try { await job; } finally { if (asking.get(mount) === job) asking.delete(mount); }
    }));
    return ops.map((op) => (!op ? null : once(op) ? op.answer ?? null : keptValue(op)?.value ?? null));
  }

  /** What is known about a path, read without touching any drive: ok (with real path, kind, size) / missing / hung / unknown. */
  function fact(p) {
    const full = path.resolve(String(p || '/'));
    if (isHung(full)) return { state: 'hung' };
    const e = keptValue({ op: 'fact', path: full });
    if (!e) return { state: 'unknown' };
    return e.value ? { state: 'ok', ...e.value } : { state: 'missing' };
  }

  /** A saved result in a bot's folder, as last checked by the helper (no bytes): { name, type } / null / undefined when not known. */
  function artifact(cwd, raw) {
    if (isHung(cwd)) return null;
    const e = keptValue({ op: 'artifact', cwd: path.resolve(String(cwd || '/')), raw: String(raw || '') });
    return e ? e.value : undefined;
  }

  /**
   * A project folder's git save state (branch, changed files, last commits) as the helper last saw it. Asked at most
   * every `freshMs` (learnGit) and kept for `gitKeepMs`, so a bot's hand-over note still has it when the turn that
   * writes the note starts before that turn's own look. null when not known or the drive is not answering.
   */
  function git(cwd) {
    if (!cwd || isHung(cwd)) return null;
    return keptValue({ op: 'git', path: path.resolve(String(cwd)) }, gitKeepMs)?.value ?? null;
  }

  return {
    ask, fact, artifact, isHung, git,
    // git can take longer than a look at a folder, so it has its own, longer limit: a slow git on a busy computer
    // never marks the drive; a drive that truly stops answering is found by the folder looks (learn) first.
    learnGit: (cwd) => (cwd ? ask([{ op: 'git', path: path.resolve(String(cwd)) }], { timeoutMs: 5000 }) : Promise.resolve([])),
    learn: (paths, opts) => ask([...new Set(paths.filter(Boolean).map((p) => path.resolve(String(p))))].map((p) => ({ op: 'fact', path: p })), opts),
    /** Folders (of the given ones) whose drive is not answering right now. */
    hungOf: (paths) => paths.filter(Boolean).filter((p) => isHung(p)),
    forget: () => { kept.clear(); hungUntil.clear(); },
  };
}

/** The bridge's one probe. Tests make their own with createFolderProbe(). */
export const folders = createFolderProbe();
