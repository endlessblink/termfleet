import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const DIR = process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol');
const USERS = path.join(DIR, 'users.json');
const SECRET = path.join(DIR, 'session.key');

const readJson = (p, fallback) => {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
};

function ensureDir() {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
}

/** One long-lived secret used to sign session cookies. */
function sessionSecret({ create = true } = {}) {
  if (create) {
    ensureDir();
    if (!fs.existsSync(SECRET)) {
      fs.writeFileSync(SECRET, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
    }
  }
  return fs.readFileSync(SECRET, 'utf8').trim();
}

function rotateSessionSecret() {
  ensureDir();
  fs.writeFileSync(SECRET, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
}

const load = () => readJson(USERS, { users: [] });

function save(data) {
  ensureDir();
  fs.writeFileSync(USERS, JSON.stringify(data, null, 2), { mode: 0o600 });
}

export const hasAccount = () => load().users.length > 0;
export const normaliseEmail = (e) => String(e || '').trim().toLowerCase();

function hash(password, salt) {
  return crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
}

export function createAccount(email, password) {
  const mail = normaliseEmail(email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return { error: 'That does not look like an email address.' };
  if (String(password).length < 8) return { error: 'Use at least 8 characters.' };

  const data = load();
  if (data.users.some((u) => u.email === mail)) return { error: 'That account already exists.' };

  const salt = crypto.randomBytes(16).toString('hex');
  data.users.push({ id: crypto.randomUUID(), email: mail, salt, hash: hash(password, salt), createdAt: Date.now() });
  save(data);
  return { ok: true, email: mail };
}

export function verify(email, password) {
  const mail = normaliseEmail(email);
  const user = load().users.find((u) => u.email === mail);
  // Hash regardless, so a wrong email costs the same time as a wrong password.
  const candidate = hash(password, user ? user.salt : 'absent-user-salt');
  if (!user) return null;
  const a = Buffer.from(candidate);
  const b = Buffer.from(user.hash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return { id: user.id, email: user.email };
}

/** The owner, for the in-app Agents tab that runs on this same machine. */
export function ownerUser() {
  const user = load().users[0];
  return user ? { id: user.id, email: user.email } : null;
}

export function verifyOwner(password) {
  const user = load().users[0];
  const candidate = hash(password, user ? user.salt : 'absent-user-salt');
  if (!user) return null;
  const actual = Buffer.from(candidate);
  const expected = Buffer.from(user.hash);
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  return { id: user.id, email: user.email };
}

export function resetPassword(email, password) {
  const mail = normaliseEmail(email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return { error: 'That does not look like an email address.' };
  if (String(password).length < 8) return { error: 'Use at least 8 characters.' };

  const data = load();
  const index = data.users.findIndex((user) => user.email === mail);
  if (index < 0) return { error: 'That account does not exist.' };

  const salt = crypto.randomBytes(16).toString('hex');
  const user = {
    ...data.users[index],
    id: crypto.randomUUID(),
    salt,
    hash: hash(password, salt),
  };
  data.users[index] = user;
  save(data);
  rotateSessionSecret();
  return { ok: true, user: { id: user.id, email: user.email } };
}

export function resetOwnerPassword(password) {
  const data = load();
  const owner = data.users[0];
  if (!owner) return { error: 'No owner account exists yet.' };
  return resetPassword(owner.email, password);
}

const RECOVERY_TTL_MS = 10 * 60_000;

export function mintRecoveryToken(now = Date.now()) {
  const expires = now + RECOVERY_TTL_MS;
  const nonce = crypto.randomBytes(16).toString('hex');
  const body = `${expires}.${nonce}`;
  const signature = crypto.createHmac('sha256', sessionSecret()).update(`recover.${body}`).digest('hex');
  return `${body}.${signature}`;
}

export function verifyRecoveryToken(token, now = Date.now()) {
  const [expires, nonce, signature, ...extra] = String(token || '').split('.');
  if (!expires || !nonce || !signature || extra.length > 0) return false;
  const expiresAt = Number(expires);
  if (!Number.isFinite(expiresAt) || expiresAt < now || expiresAt > now + RECOVERY_TTL_MS) return false;
  const expected = crypto.createHmac('sha256', sessionSecret())
    .update(`recover.${expires}.${nonce}`)
    .digest('hex');
  const actualBytes = Buffer.from(signature);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && crypto.timingSafeEqual(actualBytes, expectedBytes);
}

const DAYS = 120;

export function mintSession(user) {
  const expires = Date.now() + DAYS * 86400_000;
  const body = `${user.id}.${expires}`;
  const sig = crypto.createHmac('sha256', sessionSecret()).update(body).digest('hex');
  return { value: `${body}.${sig}`, maxAge: DAYS * 86400 };
}

// Optional idle sign-out (off unless TC_SESSION_IDLE_MS is set): a session that has
// not been used for that long must sign in again. Kept in memory, so a bridge
// restart starts every session's idle clock afresh.
const lastSeen = new Map();
function idleLimitMs() {
  const n = Number(process.env.TC_SESSION_IDLE_MS);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function readSession(cookie, now = Date.now(), { readOnly = false } = {}) {
  if (!cookie) return null;
  const parts = String(cookie).split('.');
  if (parts.length !== 3) return null;
  const [id, expires, sig] = parts;
  let secret;
  try { secret = sessionSecret({ create: !readOnly }); }
  catch (error) { if (readOnly) return null; throw error; }
  const expected = crypto.createHmac('sha256', secret).update(`${id}.${expires}`).digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Number(expires) < Date.now()) return null;
  const user = load().users.find((u) => u.id === id);
  if (!user) return null;
  const limit = idleLimitMs();
  if (limit) {
    const seen = lastSeen.get(sig);
    if (seen !== undefined && now - seen > limit) { lastSeen.delete(sig); return null; }
    if (lastSeen.size > 2000) for (const [k, t] of lastSeen) if (now - t > limit) lastSeen.delete(k);
    lastSeen.set(sig, now);
  }
  return { id: user.id, email: user.email };
}

/** Simple in-memory throttle: slows guessing without a database. */
const attempts = new Map();
export function tooManyAttempts(ip) {
  const now = Date.now();
  if (attempts.size > 2000) for (const [key, value] of attempts) if (value.until < now && now - (value.last || 0) > 300_000) attempts.delete(key);
  const rec = attempts.get(ip) || { count: 0, until: 0 };
  if (rec.until > now) return true;
  rec.count = now - (rec.last || 0) > 300_000 ? 1 : rec.count + 1;
  rec.last = now;
  if (rec.count > 8) { rec.until = now + 300_000; rec.count = 0; }
  attempts.set(ip, rec);
  return rec.until > now;
}
