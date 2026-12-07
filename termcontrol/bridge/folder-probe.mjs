// S2.164 / TF-265 (7 Dec 2026): one drive that stopped answering froze every bot for 25 minutes, because the
// bridge looked at bots' folders (project folder, extra folders, files a bot links to, saved results) with
// blocking file calls on its only thread.
//
// Rule now: the bridge's thread never asks a bot's folder anything. A short-lived helper process
// (folder-probe-child.mjs) asks, with a time limit, and the answers are kept for a short while. Code on the
// bridge's thread reads the kept answers; a question nobody has answered yet (first touch) is answered at once by
// a thread of its own (folder-look-now.mjs), and the bridge waits for it at most the same time limit. A drive that
// did not answer in time is "not answering" for a while: nothing under it is asked again until then, and only the
// bots that use it are marked.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createLookNow } from './folder-look-now.mjs';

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

export function createFolderProbe({ timeoutMs = 1500, startMs = 20000, freshMs = 15000, hungMs = 30000, gitKeepMs = 10 * 60_000, now = () => Date.now(), run = runChild, mounts = readMounts, lookNow } = {}) {
  // lookNow: undefined = the real first-touch thread (started on first use); null = no first-touch looks (tests of
  // the helper alone).
  let looker = lookNow;
  const firstTouch = (ops, limit) => { if (looker === undefined) looker = createLookNow(); return looker ? looker(ops, limit) : { slowStart: true }; };
  const kept = new Map();        // question -> { at, value } (value null = not there / not allowed)
  const hungUntil = new Map();   // mount point -> time until which it counts as not answering
  const asking = new Map();      // mount point -> the helper running for it now (one at a time per drive)
  let mountList = null, mountsAt = 0;
  const mountsNow = () => { if (!mountList || now() - mountsAt > 5000) { mountList = mounts(); mountsAt = now(); } return mountList; };
  const mountFor = (p) => mountOf(p, mountsNow());
  const isHung = (p) => { const until = hungUntil.get(mountFor(p)); return !!until && until > now(); };
  // A drive that starts not answering is told once to whoever listens (bot-preflight.mjs: every bot using it gets one line).
  const listeners = new Set();
  const markHung = (mount) => {
    const was = (hungUntil.get(mount) || 0) > now();
    hungUntil.set(mount, now() + hungMs);
    if (!was) for (const fn of listeners) { try { fn(mount); } catch { /* a listener never stops the marking */ } }
  };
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
      }, (error) => { if (!(error instanceof SlowStart)) markHung(mount); });
      asking.set(mount, job);
      try { await job; } finally { if (asking.get(mount) === job) asking.delete(mount); }
    }));
    return ops.map((op) => (!op ? null : once(op) ? op.answer ?? null : keptValue(op)?.value ?? null));
  }

  /**
   * Asks the first-touch thread now and keeps the answers. Waits at most the time limit; a question it did not
   * answer in time marks that drive (unless markOnTimeout is false); a thread that could not start marks nothing.
   */
  function lookFirst(ops, { limit = timeoutMs, markOnTimeout = true } = {}) {
    mountList = mounts(); mountsAt = now();
    const todo = ops.filter((op) => !isHung(subjectOf(op)));
    if (!todo.length) return null;
    const r = firstTouch(todo, limit);
    if (r.timedOut) { if (markOnTimeout) for (const op of todo) markHung(mountFor(subjectOf(op))); return r; }
    if (!r.answers) return r;
    todo.forEach((op, i) => kept.set(keyOf(op), { at: now(), value: r.answers[i] ?? null }));
    return r;
  }

  /**
   * What is known about a path: ok (with real path, kind, size) / missing / hung / unknown. Read from the kept
   * answers; a path not looked at lately is looked at now on the first-touch thread (never longer than the limit).
   * unknown only when that thread could not even start (a busy computer).
   */
  function fact(p) {
    const full = path.resolve(String(p || '/'));
    if (isHung(full)) return { state: 'hung' };
    const op = { op: 'fact', path: full };
    if (!keptValue(op)) lookFirst([op]);
    if (isHung(full)) return { state: 'hung' };
    const e = keptValue(op);
    if (!e) return { state: 'unknown' };
    return e.value ? { state: 'ok', ...e.value } : { state: 'missing' };
  }

  /** A saved result in a bot's folder (no bytes): { name, type } / null; first touch is looked at now. undefined when not known. */
  function artifact(cwd, raw) {
    if (isHung(cwd)) return null;
    const op = { op: 'artifact', cwd: path.resolve(String(cwd || '/')), raw: String(raw || '') };
    if (!keptValue(op)) lookFirst([op]);
    if (isHung(cwd)) return null;
    const e = keptValue(op);
    return e ? e.value : undefined;
  }

  /**
   * A project folder's git save state (branch, changed files, last commits). Fresh when it was looked at in the last
   * `freshMs`; otherwise looked at now on the first-touch thread (a folder that answers first). A git that is only
   * slow never marks the drive; then the last answer of the past `gitKeepMs` is used. null when not a git folder,
   * not known, or the drive is not answering.
   */
  function git(cwd) {
    if (!cwd) return null;
    const full = path.resolve(String(cwd));
    const op = { op: 'git', path: full };
    if (!keptValue(op)) {
      const f = fact(full);
      // A git that did not answer is either slow or on a drive that stopped answering since the folder was last seen
      // (a kept "answering" can be up to `freshMs` old). The folder itself is looked at again now: a drive that does not
      // answer is marked, so no caller waits on it again; a merely slow git marks nothing.
      if (f.state === 'ok' && f.kind === 'dir' && lookFirst([op], { limit: 3000, markOnTimeout: false })?.timedOut) {
        kept.delete(keyOf({ op: 'fact', path: full }));
        lookFirst([{ op: 'fact', path: full }]);
      }
    }
    if (isHung(full)) return null;
    return keptValue(op, gitKeepMs)?.value ?? null;
  }

  return {
    ask, fact, artifact, isHung, git,
    // git can take longer than a look at a folder, so it has its own, longer limit: a slow git on a busy computer
    // never marks the drive; a drive that truly stops answering is found by the folder looks (learn) first.
    learnGit: (cwd) => (cwd ? ask([{ op: 'git', path: path.resolve(String(cwd)) }], { timeoutMs: 5000 }) : Promise.resolve([])),
    // `fresh`: look again even at a folder seen answering a moment ago (before a turn starts: a drive may have stopped since).
    learn: (paths, { fresh = false, ...opts } = {}) => {
      const ops = [...new Set(paths.filter(Boolean).map((p) => path.resolve(String(p))))].map((p) => ({ op: 'fact', path: p }));
      if (fresh) for (const op of ops) kept.delete(keyOf(op));
      return ask(ops, opts);
    },
    /** fn(mount) is called once each time a drive starts not answering. Returns a function that stops it. */
    onHung: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    /** Folders (of the given ones) whose drive is not answering right now. */
    hungOf: (paths) => paths.filter(Boolean).filter((p) => isHung(p)),
    forget: () => { kept.clear(); hungUntil.clear(); },
  };
}

/** The bridge's one probe. Tests make their own with createFolderProbe(). */
export const folders = createFolderProbe();
