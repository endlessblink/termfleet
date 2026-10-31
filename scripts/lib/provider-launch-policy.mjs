import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createProviderState, stateFile } from '../../termcontrol/bridge/provider-state.mjs';

const implementationHash = createHash('sha256').update(fs.readFileSync(fileURLToPath(import.meta.url))).digest('hex');

// Cooperative launch protection, not a security boundary against the same Unix
// user editing this code or invoking a provider binary directly. No environment
// flag, task text or claimed owner-words receipt authorizes a Claude exception.
const WINDOWS = ['five_hour', 'seven_day'];
const MAX_AGE_MS = 5 * 60 * 1000;
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const timestamp = (value) => finite(value)
  ? (value < 10_000_000_000 ? value * 1000 : value)
  : typeof value === 'string' ? Date.parse(value) : NaN;

function validLatch(latch) {
  return latch?.version === 1 && latch.windows && !Array.isArray(latch.windows)
    && typeof latch.windows === 'object'
    && Object.entries(latch.windows).every(([kind, window]) => WINDOWS.includes(kind)
      && finite(window?.resetAt) && window.resetAt > 0
      && finite(window?.observedAt) && window.observedAt > 0);
}

// D96: the latch and Noam's grant live in the one provider-state file (the bridge's), not in files of their own.
// An explicit root (tests) keeps its own file inside that root. Old latch/grant files are imported once, never written.
const stateFor = (dataRoot, explicit) => createProviderState({ file: explicit ? path.join(dataRoot, 'provider-policy', 'provider-state.json') : stateFile() });
const legacyJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

/** Raw subscription windows, never rounded display percentages or clock-only renewal. */
export function evaluateClaudeQuota(record, latch, now = Date.now()) {
  if (latch != null && !validLatch(latch)) return { allowed: false, reason: 'invalid-latch', latch };
  const next = { version: 1, windows: structuredClone(latch?.windows || {}) };
  const result = (allowed, reason) => ({ allowed, reason, latch: next });
  const observedAt = record?.observedAt;
  if (!finite(now) || !finite(observedAt) || observedAt <= 0 || observedAt > now) return result(false, 'usage-unavailable');
  const fresh = now - observedAt <= MAX_AGE_MS;
  let complete = true;
  for (const kind of WINDOWS) {
    const raw = record?.rate_limits?.[kind];
    const used = raw?.used_percentage;
    const resetAt = timestamp(raw?.resets_at);
    if (!finite(used) || used < 0 || used > 100 || !finite(resetAt) || resetAt <= 0) {
      complete = false;
      continue;
    }
    const previous = next.windows[kind];
    // A historical threshold observation remains protective even when stale.
    if (used >= 85) {
      next.windows[kind] = {
        resetAt: Math.max(previous?.resetAt || 0, resetAt),
        observedAt: Math.max(previous?.observedAt || 0, observedAt),
      };
    } else if (previous && fresh && observedAt > previous.resetAt
      && resetAt > previous.resetAt && resetAt > now) {
      delete next.windows[kind];
    }
    if (resetAt <= now) complete = false;
  }
  if (Object.keys(next.windows).length) return result(false, 'quota-latched');
  if (!fresh) return result(false, 'usage-stale');
  if (!complete) return result(false, 'usage-unavailable');
  return result(true, 'quota-below-limit');
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function writeLatch(file, value) {
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  let fd;
  try {
    fd = fs.openSync(temporary, 'wx', 0o600);
    fs.writeFileSync(fd, `${JSON.stringify(value)}\n`);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temporary, file);
    const dir = fs.openSync(path.dirname(file), 'r');
    try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    try { fs.unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

function appendAudit(file, entry) {
  // One small O_APPEND write per decision, including lock-contention denials.
  const fd = fs.openSync(file, 'a', 0o600);
  try {
    const line = Buffer.from(`${JSON.stringify(entry)}\n`);
    if (fs.writeSync(fd, line) !== line.length) throw new Error('Incomplete audit write');
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  for (const directory of [path.dirname(file), path.dirname(path.dirname(file))]) {
    const dir = fs.openSync(directory, 'r');
    try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
  }
}

/**
 * Owner grant (31 Oct): Noam approves Claude starts in the app. The signed-in
 * bridge alone writes it; a grant never overrides a still-valid >= 85% latch.
 */
// Noam 31 Oct: 24 hours is limiting. The grant now lasts until he stops it (the button sends 10 years; revoking is one tap).
const GRANT_MAX_HOURS = 24 * 365 * 10;
export function readClaudeOwnerGrant({ root, now = Date.now } = {}) {
  const dataRoot = root || path.join(os.homedir(), '.local/share/terminal-workspace');
  const grant = stateFor(dataRoot, Boolean(root)).ownerGrant() || legacyJson(path.join(dataRoot, 'provider-policy/owner-grant.json'));
  return grant?.version === 1 && grant.source === 'owner-gateway' && finite(grant.until) && grant.until > now() ? grant : null;
}
export function setClaudeOwnerGrant({ hours, root, now = Date.now } = {}) {
  const dataRoot = root || path.join(os.homedir(), '.local/share/terminal-workspace');
  const state = stateFor(dataRoot, Boolean(root));
  fs.rmSync(path.join(dataRoot, 'provider-policy/owner-grant.json'), { force: true });
  if (!(hours > 0)) { state.setOwnerGrant(null); return null; }
  const at = now();
  return state.setOwnerGrant({ version: 1, source: 'owner-gateway', grantedAt: at, until: at + Math.min(hours, GRANT_MAX_HOURS) * 3600_000 });
}
/** With a grant, only a real, still-running >= 85% window (or a broken policy) blocks. */
export function grantDecision(decisionReason, latch, now) {
  // A still-running >= 85% window holds Claude whatever the current reading says (missing, stale or fresh).
  if (Object.values(latch?.windows || {}).some(window => window.resetAt > now)) return false;
  return decisionReason === 'quota-below-limit' || decisionReason === 'usage-stale' || decisionReason === 'usage-unavailable' || decisionReason === 'quota-latched';
}

/** Isolated roots are for tests; production callers use assertProviderLaunch below. */
export function createProviderLaunchPolicy({ root, now = Date.now } = {}) {
  const dataRoot = root || path.join(os.homedir(), '.local/share/terminal-workspace');
  const directory = path.join(dataRoot, 'provider-policy');
  const auditFile = path.join(directory, 'audit.jsonl');
  return {
    assertProviderLaunch(provider, { surface = 'unknown' } = {}) {
      if (provider !== 'claude') return { allowed: true, provider };
      const at = now();
      const lock = path.join(directory, 'claude.lock');
      let acquired = false;
      let quotaReason = 'policy-unavailable';
      let allowedByGrant = null;
      try {
        fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
        // The lock names its holder; one whose holder process is gone (killed mid-check) is taken over.
        try {
          let holder = null;
          try { holder = Number(fs.readFileSync(path.join(lock, 'owner'), 'utf8')); } catch { /* no owner yet */ }
          const holderGone = holder > 0 ? (() => { try { process.kill(holder, 0); return false; } catch (e) { return e.code === 'ESRCH'; } })()
            : at - fs.statSync(lock).mtimeMs > 10_000;
          if (holderGone) fs.rmSync(lock, { recursive: true, force: true });
        } catch { /* no lock */ }
        try { fs.mkdirSync(lock, { mode: 0o700 }); acquired = true; fs.writeFileSync(path.join(lock, 'owner'), String(process.pid), { mode: 0o600 }); }
        catch (error) { if (error.code === 'EEXIST') quotaReason = 'policy-busy'; throw error; }
        const state = stateFor(dataRoot, Boolean(root));
        const latch = state.latch() ?? readJson(path.join(directory, 'claude-latch.json'));
        let usage = null;
        // newest reading of the one home and the terminal status line's file (still a writer until its hook is retired)
        try { usage = [readJson(path.join(dataRoot, 'usage/claude.json')), state.usage('claude')].filter(Boolean).sort((a, b) => (b.observedAt || 0) - (a.observedAt || 0))[0] ?? null; } catch { /* unknown usage denies */ }
        const decision = evaluateClaudeQuota(usage, latch, at);
        if (decision.reason !== 'invalid-latch') state.setLatch(decision.latch);
        quotaReason = decision.reason;
        // D86 (Noam 31 Oct): Claude is always available. Only a real, still-running >= 85% window holds it; a stale or
        // missing reading or a missing approval never does.
        // Noam 31 Oct: "will I be able to easily overwrite the 80-85 limit if I need to?" Yes: his own Allow tap (a signed-in
        // grant, at most 24 hours at a time) lifts the 85% hold too; without it the hold stands.
        const ownerGrant = readClaudeOwnerGrant({ root: dataRoot, now: () => at });
        if (ownerGrant || grantDecision(decision.reason, decision.latch, at)) {
          try { appendAudit(auditFile, { version: 1, id: randomUUID(), at, provider: 'claude', outcome: 'allowed', reason: ownerGrant ? 'owner-grant' : 'always-available', quotaReason: decision.reason, pid: process.pid, surface: typeof surface === 'string' && /^[a-zA-Z0-9_.:/-]{1,100}$/.test(surface) ? surface : 'unknown' }); }
          catch { /* unavailable audit cannot authorize */ throw new Error('audit-unavailable'); }
          allowedByGrant = { allowed: true, provider: 'claude', via: 'always-available', usage: decision.reason };
        }
      } catch { /* every policy/storage failure denies; never discard a corrupt latch */ }
      finally {
        if (acquired) {
          try { fs.rmSync(path.join(lock, 'owner'), { force: true }); fs.rmdirSync(lock); } catch { quotaReason = 'policy-unavailable'; }
        }
      }
      if (allowedByGrant) return allowedByGrant;
      const reason = quotaReason === 'quota-below-limit' ? 'owner-approval-required' : quotaReason;
      const entry = {
        version: 1, id: randomUUID(), at, provider: 'claude', outcome: 'denied', reason,
        quotaReason, standingRule: 'owner-approval-required', pid: process.pid,
        surface: typeof surface === 'string' && /^[a-zA-Z0-9_.:/-]{1,100}$/.test(surface) ? surface : 'unknown',
      };
      let audited = false;
      try { appendAudit(auditFile, entry); audited = true; } catch { /* unavailable audit cannot authorize */ }
      const error = new Error(`Claude launch denied: ${audited ? reason : 'audit-unavailable'}. Noam must explicitly authorize Claude through a protected owner approval path; agent flags and environment variables are not approval.`);
      error.code = 'CLAUDE_LAUNCH_DENIED';
      error.reason = audited ? reason : 'audit-unavailable';
      error.auditFile = auditFile;
      error.auditId = audited ? entry.id : undefined;
      throw error;
    },
  };
}

export function assertProviderLaunch(provider, options) {
  return createProviderLaunchPolicy().assertProviderLaunch(provider, options);
}

/** Owner-readable diagnostics, with no prompts, command arguments or credentials. */
export function providerLaunchStatus() {
  const root = path.join(os.homedir(), '.local/share/terminal-workspace');
  let usage = null, latch = null, recent = [];
  try { usage = readJson(path.join(root, 'usage/claude.json')); } catch { /* deny unknown */ }
  try { latch = createProviderState({ file: stateFile() }).latch() ?? readJson(path.join(root, 'provider-policy/claude-latch.json')); } catch { latch = {}; }
  let fd;
  try {
    fd = fs.openSync(path.join(root, 'provider-policy/audit.jsonl'), 'r');
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - 65536);
    const buffer = Buffer.alloc(size - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    const lines = buffer.toString('utf8').trim().split('\n');
    if (start) lines.shift();
    recent = lines.slice(-30).flatMap(line => {
      try { const x = JSON.parse(line); return [{ id: x.id, at: x.at, provider: x.provider, outcome: x.outcome, reason: x.reason, surface: x.surface }]; }
      catch { return []; }
    });
  } catch { /* no audit yet */ }
  finally { if (fd !== undefined) fs.closeSync(fd); }
  return { standingRule: 'always-available-below-85-percent (D86); the owner Allow lifts the 85% hold', claudeAllowed: !(Object.values(latch?.windows || {}).some((w) => w.resetAt > Date.now())) || Boolean(readClaudeOwnerGrant()),
    quota: evaluateClaudeQuota(usage, latch), recent, implementationHash,
    protection: 'cooperative-launch-checks', credentialIsolation: false };
}
